import { randomBytes } from "node:crypto";
import { lstat, mkdir, readlink, rename, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../../src/server/config.js";
import { StoredDb } from "../../src/server/db.js";
import { EventHub } from "../../src/server/events.js";
import { JobService } from "../../src/server/jobs.js";
import { MutationQueue, Mutations, type RenameImpl } from "../../src/server/mutations.js";
import { ShareService } from "../../src/server/shares.js";
import { Workspace } from "../../src/server/workspace.js";
import type { Job } from "../../src/shared/jobs.js";
import {
  createContext,
  disposeContext,
  fullSessionCookie,
  startApp,
  type TestContext,
  waitForJob,
} from "./helpers.js";

const STARTING = "starting-password-1";
const PASSWORD = "jobs-test-password-2";

let ctx: TestContext;
let app: FastifyInstance;
let cookie: string;

async function write(relPath: string, data: string | Buffer): Promise<string> {
  const abs = join(ctx.workspaceDir, ...relPath.split("/"));
  await mkdir(join(abs, ".."), { recursive: true });
  await writeFile(abs, data);
  return abs;
}

function tokenFrom(url: string): string {
  const match = /\/s\/([0-9A-Za-z]{22})\//.exec(url);
  if (match?.[1] === undefined) throw new Error(`no token in URL: ${url}`);
  return match[1];
}

function post(url: string, body: unknown, headers: Record<string, string> = {}) {
  return app.inject({ method: "POST", url, payload: body, headers: { cookie, ...headers } });
}

function list(path?: string) {
  return app.inject({
    method: "GET",
    url: path === undefined ? "/api/files" : `/api/files?path=${encodeURIComponent(path)}`,
    headers: { cookie },
  });
}

async function exists(relPath: string): Promise<boolean> {
  return (await lstat(join(ctx.workspaceDir, ...relPath.split("/"))).catch(() => null)) !== null;
}

function standaloneServices(opts: { renameImpl?: RenameImpl; mutationsRename?: RenameImpl } = {}) {
  const dataDir = join(ctx.root, `standalone-${randomBytes(4).toString("hex")}`);
  const workspaceDir = join(ctx.root, `ws-${randomBytes(4).toString("hex")}`);
  const db = new StoredDb(dataDir);
  const workspace = new Workspace(workspaceDir);
  const shares = new ShareService(db, loadConfig({ STORED_DATA_DIR: dataDir }));
  const events = new EventHub();
  const queue = new MutationQueue();
  const mutations = new Mutations(workspace, shares, queue, opts.mutationsRename);
  const jobs = new JobService({ db, workspace, mutations, events, renameImpl: opts.renameImpl });
  return { db, workspace, shares, events, mutations, jobs };
}

async function waitForStandalone(jobs: JobService, id: string): Promise<Job> {
  const deadline = Date.now() + 5000;
  for (;;) {
    const job = jobs.list().find((entry) => entry.id === id);
    if (job !== undefined && (job.state === "done" || job.state === "failed")) return job;
    if (Date.now() >= deadline) throw new Error(`Timed out waiting for standalone job ${id}`);
    await new Promise((done) => setTimeout(done, 20));
  }
}

beforeEach(async () => {
  ctx = await createContext({ STORED_ADMIN_PASSWORD: STARTING });
  app = await startApp(ctx);
  cookie = await fullSessionCookie(app, STARTING, PASSWORD);
});

afterEach(async () => {
  await disposeContext(ctx);
});

describe("POST /api/files/copy", () => {
  it("copies a file with exact bytes, progress and conflict naming, without copying shares", async () => {
    const bytes = Buffer.from("copy payload 1234567890");
    await write("a.txt", bytes);
    await write("dest/keep.txt", "keep");
    const shared = await post("/api/shares", { path: "a.txt" });
    expect(shared.statusCode).toBe(201);

    const created = await post("/api/files/copy", { path: "a.txt", destination: "dest" });
    expect(created.statusCode).toBe(202);
    const queued = created.json().job as Job;
    expect(queued.id).toMatch(/^[0-9a-f]{32}$/);
    expect(["queued", "running"]).toContain(queued.state);
    expect(queued.destination).toBe("dest");

    const done = await waitForJob(app, cookie, queued.id);
    expect(done.state).toBe("done");
    expect(done.error).toBeNull();
    expect(done.bytesTotal).toBe(bytes.length);
    expect(done.bytesDone).toBe(bytes.length);

    const listing = await list("dest");
    const names = (listing.json().entries as Array<{ name: string; share: unknown }>).map(
      (e) => e.name,
    );
    expect(names).toEqual(["a.txt", "keep.txt"]);
    expect(
      (listing.json().entries as Array<{ name: string; share: unknown }>).find(
        (e) => e.name === "a.txt",
      )?.share,
    ).toBeNull();
    expect(await readlink(join(ctx.workspaceDir, "dest", "a.txt")).catch(() => null)).toBeNull();
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/api/files/content?path=dest/a.txt",
          headers: { cookie },
        })
      ).rawPayload,
    ).toEqual(bytes);

    const sameFolder = await post("/api/files/copy", { path: "a.txt", destination: "" });
    expect(sameFolder.statusCode).toBe(202);
    expect((await waitForJob(app, cookie, sameFolder.json().job.id)).state).toBe("done");
    expect(await exists("a (1).txt")).toBe(true);
    const again = await post("/api/files/copy", { path: "a.txt", destination: "" });
    expect((await waitForJob(app, cookie, again.json().job.id)).state).toBe("done");
    expect(await exists("a (2).txt")).toBe(true);
  });

  it("copies folders recursively and recreates symlinks without following them", async () => {
    const nested = Buffer.from("nested content");
    await write("tree/sub/deep/file.bin", nested);
    await symlink(
      join(ctx.workspaceDir, "tree", "sub"),
      join(ctx.workspaceDir, "tree", "link"),
      "dir",
    );
    await mkdir(join(ctx.workspaceDir, "out"), { recursive: true });

    const created = await post("/api/files/copy", { path: "tree", destination: "out" });
    expect(created.statusCode).toBe(202);
    const done = await waitForJob(app, cookie, created.json().job.id);
    expect(done.state).toBe("done");
    expect(done.bytesTotal).toBe(nested.length);
    expect(done.bytesDone).toBe(nested.length);

    const copyLink = join(ctx.workspaceDir, "out", "tree", "link");
    const stat = await lstat(copyLink);
    expect(stat.isSymbolicLink()).toBe(true);
    expect(await readlink(copyLink)).toBe(join(ctx.workspaceDir, "tree", "sub"));
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/api/files/content?path=out/tree/sub/deep/file.bin",
          headers: { cookie },
        })
      ).rawPayload,
    ).toEqual(nested);
  });

  it("validates API-time errors and auth", async () => {
    await write("a.txt", "x");
    await write("folder/child.txt", "y");
    expect(
      (await post("/api/files/copy", { path: "a.txt", destination: "missing" })).statusCode,
    ).toBe(404);
    expect(
      (await post("/api/files/copy", { path: "a.txt", destination: "a.txt" })).statusCode,
    ).toBe(404);
    const self = await post("/api/files/copy", { path: "folder", destination: "folder" });
    expect(self.statusCode).toBe(400);
    expect(self.json().error.message).toBe("You can't copy a folder into itself.");
    const inside = await post("/api/files/copy", { path: "folder", destination: "folder/child" });
    expect(inside.statusCode).toBe(400);
    expect((await post("/api/files/copy", { path: "", destination: "" })).statusCode).toBe(400);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/files/copy",
          payload: { path: "a.txt", destination: "" },
        })
      ).statusCode,
    ).toBe(401);
  });
});

describe("POST /api/files/move", () => {
  it("moves files and folders, renames on conflict and rewrites shares", async () => {
    await write("file.txt", "moved bytes");
    await write("box/inner.txt", "inside box");
    await write("dest/file.txt", "existing");
    const fileShare = await post("/api/shares", { path: "file.txt" });
    const fileToken = tokenFrom(fileShare.json().share.url as string);
    const innerShare = await post("/api/shares", { path: "box/inner.txt" });
    const innerToken = tokenFrom(innerShare.json().share.url as string);

    const sameParent = await post("/api/files/move", { path: "file.txt", destination: "" });
    expect(sameParent.statusCode).toBe(400);
    expect(sameParent.json().error.message).toBe("That item is already in that folder.");

    const fileMove = await post("/api/files/move", { path: "file.txt", destination: "dest" });
    expect(fileMove.statusCode).toBe(202);
    expect((await waitForJob(app, cookie, fileMove.json().job.id)).state).toBe("done");
    expect(await exists("file.txt")).toBe(false);
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/api/files/content?path=dest/file.txt",
          headers: { cookie },
        })
      ).body,
    ).toBe("existing");
    expect(await exists("dest/file (1).txt")).toBe(true);
    const destListing = await list("dest");
    expect(
      (destListing.json().entries as Array<{ name: string; share: { url: string } | null }>).find(
        (e) => e.name === "file (1).txt",
      )?.share?.url,
    ).toContain(`/s/${fileToken}/file-1-`);
    expect((await app.inject({ method: "GET", url: `/s/${fileToken}/x.txt` })).body).toBe(
      "moved bytes",
    );
    expect((await post("/api/shares", { path: "file.txt" })).statusCode).toBe(404);

    const folderMove = await post("/api/files/move", { path: "box", destination: "dest" });
    expect((await waitForJob(app, cookie, folderMove.json().job.id)).state).toBe("done");
    expect(await exists("box")).toBe(false);
    expect((await app.inject({ method: "GET", url: `/s/${innerToken}/x.txt` })).body).toBe(
      "inside box",
    );
    const boxListing = await list("dest/box");
    expect(
      (boxListing.json().entries as Array<{ name: string; share: { url: string } | null }>).find(
        (e) => e.name === "inner.txt",
      )?.share?.url,
    ).toContain(`/s/${innerToken}/inner-`);
  });

  it("validates self-containment, destinations and auth", async () => {
    await write("folder/child.txt", "y");
    const intoSelf = await post("/api/files/move", { path: "folder", destination: "folder" });
    expect(intoSelf.statusCode).toBe(400);
    expect(intoSelf.json().error.message).toBe("You can't move a folder into itself.");
    expect(
      (await post("/api/files/move", { path: "folder", destination: "folder/child" })).statusCode,
    ).toBe(400);
    expect(
      (await post("/api/files/move", { path: "folder", destination: "missing" })).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/files/move",
          payload: { path: "folder", destination: "" },
        })
      ).statusCode,
    ).toBe(401);
  });

  it("falls back to stage-copy + delete on EXDEV and rewrites shares", async () => {
    let exdevThrown = false;
    const exdev = Object.assign(new Error("cross-device link"), { code: "EXDEV" });
    const renameImpl: RenameImpl = async (from, to) => {
      if (!exdevThrown) {
        exdevThrown = true;
        throw exdev;
      }
      await rename(from, to);
    };
    const { db, workspace, shares, jobs, events, mutations } = standaloneServices({ renameImpl });
    try {
      await mkdir(join(workspace.root, "src"), { recursive: true });
      await mkdir(join(workspace.root, "dest"), { recursive: true });
      await writeFile(join(workspace.root, "src", "file.txt"), "cross fs");
      const { token } = shares.ensureShare("src/file.txt");

      const enqueued = jobs.enqueue("move", "src", "dest");
      const done = await waitForStandalone(jobs, enqueued.id);
      expect(exdevThrown).toBe(true);
      expect(done.state).toBe("done");
      expect(done.error).toBeNull();
      expect(done.bytesTotal).toBe(8);
      expect(done.bytesDone).toBe(8);
      expect(await lstat(join(workspace.root, "src")).catch(() => null)).toBeNull();
      expect(await workspace.list(["dest", "src"])).toMatchObject({
        entries: [{ name: "file.txt", kind: "file", size: 8 }],
      });
      expect(shares.findByPath("src/file.txt")).toBeNull();
      expect(shares.findByPath("dest/src/file.txt")).toBe(token);
      expect(events.size).toBe(0);
      expect(await mutations.queue.run(() => true)).toBe(true);
    } finally {
      await jobs.dispose();
      events.closeAll();
      db.close();
    }
  });

  it("keeps the source intact when the EXDEV fallback copy fails", async () => {
    const exdev = Object.assign(new Error("cross-device link"), { code: "EXDEV" });
    let exdevThrown = false;
    const jobRename: RenameImpl = async () => {
      if (!exdevThrown) {
        exdevThrown = true;
        throw exdev;
      }
      throw new Error("unexpected second call");
    };
    const commitRename: RenameImpl = async () => {
      throw Object.assign(new Error("commit refused"), { code: "EACCES" });
    };
    const { db, workspace, jobs, events, mutations } = standaloneServices({
      renameImpl: jobRename,
      mutationsRename: commitRename,
    });
    try {
      await mkdir(join(workspace.root, "src"), { recursive: true });
      await mkdir(join(workspace.root, "dest"), { recursive: true });
      await writeFile(join(workspace.root, "src", "file.txt"), "keep me");

      const enqueued = jobs.enqueue("move", "src", "dest");
      const done = await waitForStandalone(jobs, enqueued.id);
      expect(done.state).toBe("failed");
      expect(done.error).toContain('Couldn\'t move "src"');
      expect(exdevThrown).toBe(true);
      expect((await lstat(join(workspace.root, "src", "file.txt"))).isFile()).toBe(true);
      expect((await workspace.list(["dest"])).entries).toEqual([]);
      expect(await mutations.queue.run(() => true)).toBe(true);
    } finally {
      await jobs.dispose();
      events.closeAll();
      db.close();
    }
  });

  it("surfaces the delete summary when the EXDEV post-commit source delete fails", async () => {
    const exdev = Object.assign(new Error("cross-device link"), { code: "EXDEV" });
    let exdevThrown = false;
    const renameImpl: RenameImpl = async (from, to) => {
      if (!exdevThrown) {
        exdevThrown = true;
        throw exdev;
      }
      await rename(from, to);
    };
    const { db, workspace, jobs, events, mutations } = standaloneServices({ renameImpl });
    vi.spyOn(mutations, "removeOne").mockRejectedValue(new Error("delete refused"));
    try {
      await mkdir(join(workspace.root, "src"), { recursive: true });
      await mkdir(join(workspace.root, "dest"), { recursive: true });
      await writeFile(join(workspace.root, "src", "file.txt"), "cross fs");

      const enqueued = jobs.enqueue("move", "src", "dest");
      const done = await waitForStandalone(jobs, enqueued.id);
      expect(exdevThrown).toBe(true);
      expect(done.state).toBe("failed");
      expect(done.error).toContain('Couldn\'t move "src"');
      expect(done.error).toContain("could not be deleted:");
      expect(done.error).not.toContain("An unexpected error occurred.");
      expect((await lstat(join(workspace.root, "dest", "src", "file.txt"))).isFile()).toBe(true);
      expect((await lstat(join(workspace.root, "src", "file.txt"))).isFile()).toBe(true);
      expect(await mutations.queue.run(() => true)).toBe(true);
    } finally {
      vi.restoreAllMocks();
      await jobs.dispose();
      events.closeAll();
      db.close();
    }
  });
});

describe("POST /api/files/delete", () => {
  it("deletes files, descendants and shares; symlinks are unlinks only", async () => {
    await write("gone.txt", "bye");
    const fileToken = tokenFrom((await post("/api/shares", { path: "gone.txt" })).json().share.url);
    const delFile = await post("/api/files/delete", { path: "gone.txt" });
    expect(delFile.statusCode).toBe(202);
    const fileDone = await waitForJob(app, cookie, delFile.json().job.id);
    expect(fileDone.state, fileDone.error ?? "").toBe("done");
    expect(fileDone.bytesTotal).toBe(3);
    expect(fileDone.bytesDone).toBe(3);
    expect(await exists("gone.txt")).toBe(false);
    expect(
      (await app.inject({ method: "GET", url: `/s/${fileToken}/gone-123456.txt` })).statusCode,
    ).toBe(404);

    await write("tree/sub/a.txt", "aaaa");
    await write("tree/b.txt", "bb");
    const innerToken = tokenFrom(
      (await post("/api/shares", { path: "tree/sub/a.txt" })).json().share.url,
    );
    await symlink(join(ctx.workspaceDir, "keep.txt"), join(ctx.workspaceDir, "link.txt"), "file");
    await write("keep.txt", "still here");

    const delTree = await post("/api/files/delete", { path: "tree" });
    expect((await waitForJob(app, cookie, delTree.json().job.id)).state).toBe("done");
    expect(await exists("tree")).toBe(false);
    expect(
      (await app.inject({ method: "GET", url: `/s/${innerToken}/a-123456.txt` })).statusCode,
    ).toBe(404);

    const delLink = await post("/api/files/delete", { path: "link.txt" });
    expect((await waitForJob(app, cookie, delLink.json().job.id)).state).toBe("done");
    expect(await exists("link.txt")).toBe(false);
    expect(await exists("keep.txt")).toBe(true);
  });

  it("validates root, missing path and auth; tolerates ENOENT inside the job", async () => {
    expect((await post("/api/files/delete", { path: "" })).statusCode).toBe(400);
    expect((await post("/api/files/delete", { path: "missing" })).statusCode).toBe(404);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/files/delete",
          payload: { path: "missing" },
        })
      ).statusCode,
    ).toBe(401);

    const { db, workspace, shares, jobs, events } = standaloneServices();
    try {
      const enqueued = jobs.enqueue("delete", "vanished.txt", null);
      const done = await waitForStandalone(jobs, enqueued.id);
      expect(done.state).toBe("done");
      expect(done.bytesTotal).toBe(0);
      expect(workspace.root).toBeTruthy();
      expect(shares).toBeTruthy();
    } finally {
      await jobs.dispose();
      events.closeAll();
      db.close();
    }
  });
});

describe("GET /api/jobs, prune and boot recovery", () => {
  it("lists active plus up to 50 recent terminal jobs newest first and prunes old/overflow", async () => {
    const { db, workspace, shares, events, mutations, jobs } = standaloneServices();
    try {
      const now = Date.now();
      const insert = db.db.prepare(
        "INSERT INTO jobs (id, type, path, destination, state, bytes_total, bytes_done, error, created_at, started_at, finished_at) VALUES (?, 'copy', 'a.txt', '', ?, 0, 0, NULL, ?, ?, ?)",
      );
      const old = now - 10 * 24 * 60 * 60 * 1000;
      for (let i = 0; i < 55; i += 1) {
        insert.run(`old${i}`, "done", old + i, old + i, old + i);
      }
      for (let i = 0; i < 55; i += 1) {
        insert.run(
          `recent${String(i).padStart(2, "0")}`,
          "done",
          now - 55 + i,
          now - 55 + i,
          now - 55 + i,
        );
      }
      insert.run("queued1", "queued", now + 1, null, null);
      insert.run("running1", "running", now + 2, now + 2, null);

      expect(
        jobs
          .list()
          .map((job) => job.id)
          .slice(0, 2),
      ).toEqual(["running1", "queued1"]);
      expect(jobs.list().length).toBe(52);
      jobs.prune();
      const listed = jobs.list();
      expect(listed.filter((job) => job.state === "done").length).toBeLessThanOrEqual(50);
      expect(
        listed.every(
          (job) => job.state !== "done" || (job.finishedAt ?? 0) >= now - 7 * 24 * 60 * 60 * 1000,
        ),
      ).toBe(true);
      expect(listed.find((job) => job.id === "recent54")).toBeDefined();
      expect(listed.find((job) => job.id === "recent00")).toBeUndefined();
      expect(listed.find((job) => job.id === "old0")).toBeUndefined();
      expect(db.db.prepare("SELECT COUNT(*) AS count FROM jobs").get()).toEqual({ count: 52 });
      expect(workspace.root).toBeTruthy();
      expect(shares).toBeTruthy();
      expect(events.size).toBe(0);
      await mutations.queue.run(() => true);
    } finally {
      await jobs.dispose();
      events.closeAll();
      db.close();
    }
  });

  it("marks queued/running rows interrupted and clears .stored/tmp on recover()", async () => {
    const { db, workspace, shares, events, mutations, jobs } = standaloneServices();
    try {
      const tmp = join(workspace.root, ".stored", "tmp");
      await mkdir(tmp, { recursive: true });
      await writeFile(join(tmp, "leftover-stage"), "stale");
      const now = Date.now();
      const insert = db.db.prepare(
        "INSERT INTO jobs (id, type, path, destination, state, bytes_total, bytes_done, error, created_at, started_at, finished_at) VALUES (?, 'delete', 'a.txt', NULL, ?, 0, 0, NULL, ?, NULL, NULL)",
      );
      insert.run("stale-queued", "queued", now - 1000);
      insert.run("stale-running", "running", now - 900);

      await jobs.recover();
      const rows = db.db
        .prepare("SELECT id, state, finished_at FROM jobs ORDER BY id")
        .all() as Array<{
        id: string;
        state: string;
        finished_at: number | null;
      }>;
      expect(rows.map((row) => [row.id, row.state])).toEqual([
        ["stale-queued", "interrupted"],
        ["stale-running", "interrupted"],
      ]);
      expect(rows.every((row) => typeof row.finished_at === "number")).toBe(true);
      expect(await lstat(join(tmp, "leftover-stage")).catch(() => null)).toBeNull();
      expect((await lstat(tmp)).isDirectory()).toBe(true);
      expect(shares).toBeTruthy();
      await mutations.queue.run(() => true);
    } finally {
      await jobs.dispose();
      events.closeAll();
      db.close();
    }
  });

  it("serves the job list over the API", async () => {
    const before = await app.inject({ method: "GET", url: "/api/jobs", headers: { cookie } });
    expect(before.statusCode).toBe(200);
    expect(before.json().jobs).toEqual([]);
    expect((await app.inject({ method: "GET", url: "/api/jobs" })).statusCode).toBe(401);

    await write("a.txt", "x");
    const created = await post("/api/files/delete", { path: "a.txt" });
    const done = await waitForJob(app, cookie, created.json().job.id);
    const after = await app.inject({ method: "GET", url: "/api/jobs", headers: { cookie } });
    expect(after.json().jobs).toEqual([done]);
    await rm(join(ctx.workspaceDir, ".stored", "tmp"), { recursive: true, force: true });
  });
});

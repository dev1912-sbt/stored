import { lstat, mkdir, readFile, readlink, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../../src/server/config.js";
import { StoredDb } from "../../src/server/db.js";
import {
  conflictCandidates,
  MutationQueue,
  Mutations,
  nextFreeName,
  validateEntryName,
} from "../../src/server/mutations.js";
import { ShareService } from "../../src/server/shares.js";
import { Workspace } from "../../src/server/workspace.js";
import {
  createContext,
  disposeContext,
  fullSessionCookie,
  login,
  setCookieValue,
  startApp,
  type TestContext,
} from "./helpers.js";

const STARTING = "starting-password-1";
const PASSWORD = "mutations-test-password-2";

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

beforeEach(async () => {
  ctx = await createContext({ STORED_ADMIN_PASSWORD: STARTING });
  app = await startApp(ctx);
  cookie = await fullSessionCookie(app, STARTING, PASSWORD);
});

afterEach(async () => {
  await disposeContext(ctx);
});

describe("name validation and conflict naming", () => {
  it("enforces the exact D4 messages and root-only .stored reserved rule", () => {
    expect(() => validateEntryName("", { atRoot: true })).toThrow("Enter a name.");
    expect(() => validateEntryName(undefined, { atRoot: false })).toThrow("Enter a name.");
    expect(() => validateEntryName(".", { atRoot: true })).toThrow("That name isn't allowed.");
    expect(() => validateEntryName("..", { atRoot: false })).toThrow("That name isn't allowed.");
    expect(() => validateEntryName("a\u0001", { atRoot: false })).toThrow(
      "That name isn't allowed.",
    );
    expect(() => validateEntryName("a\u007f", { atRoot: false })).toThrow(
      "That name isn't allowed.",
    );
    expect(() => validateEntryName("a/b", { atRoot: false })).toThrow(
      "Names can't contain / or \\",
    );
    expect(() => validateEntryName("a\\b", { atRoot: false })).toThrow(
      "Names can't contain / or \\",
    );
    expect(() => validateEntryName(`${"a".repeat(256)}`, { atRoot: false })).toThrow(
      "That name is too long.",
    );
    expect(() => validateEntryName(`${"é".repeat(128)}`, { atRoot: false })).toThrow(
      "That name is too long.",
    );
    expect(() => validateEntryName(".stored", { atRoot: true })).toThrow("That name is reserved.");
    expect(validateEntryName(".stored", { atRoot: false })).toBe(".stored");
    expect(validateEntryName("a.txt", { atRoot: true })).toBe("a.txt");
  });

  it("produces name (1).ext candidates for files and keeps dots for dirs", () => {
    expect([...conflictCandidates("a.txt", false)].slice(0, 3)).toEqual([
      "a.txt",
      "a (1).txt",
      "a (2).txt",
    ]);
    expect([...conflictCandidates("my.folder", true)].slice(0, 3)).toEqual([
      "my.folder",
      "my.folder (1)",
      "my.folder (2)",
    ]);
    expect([...conflictCandidates(".env", false)].slice(0, 2)).toEqual([".env", ".env (1)"]);
  });

  it("skips existing files, directories and dangling symlinks in nextFreeName", async () => {
    const dir = join(ctx.workspaceDir, "targets");
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "a.txt"), "x");
    await mkdir(join(dir, "a (1).txt"));
    await symlink(join(dir, "nowhere"), join(dir, "a (2).txt"), "file");
    expect(await nextFreeName(dir, "a.txt", false)).toBe("a (3).txt");
  });

  it("keeps the FIFO chain alive after a rejected task", async () => {
    const queue = new MutationQueue();
    const first = queue.run(async () => {
      throw new Error("boom");
    });
    const second = queue.run(() => 42);
    await expect(first).rejects.toThrow("boom");
    expect(await second).toBe(42);
  });

  it("commits a staged file with conflict naming and removes the temp link", async () => {
    const dataDir = join(ctx.root, "commit-data");
    const workspaceDir = join(ctx.root, "commit-ws");
    const db = new StoredDb(dataDir);
    try {
      const workspace = new Workspace(workspaceDir);
      const shares = new ShareService(db, loadConfig({ STORED_DATA_DIR: dataDir }));
      const mutations = new Mutations(workspace, shares, new MutationQueue());
      const tmp = join(workspaceDir, ".stored", "tmp");
      await mkdir(tmp, { recursive: true });
      const staged = join(tmp, "pending.bin");
      await writeFile(staged, "staged bytes");
      await writeFile(join(workspaceDir, "a.bin"), "existing");
      await writeFile(join(workspaceDir, "a (1).bin"), "existing 1");

      const rel = await mutations.commitStagedFile(staged, [], "a.bin");
      expect(rel).toBe("a (2).bin");
      expect(await readFile(join(workspaceDir, "a (2).bin"), "utf8")).toBe("staged bytes");
      expect(await readFile(join(workspaceDir, "a.bin"), "utf8")).toBe("existing");
      expect(await lstat(staged).catch(() => null)).toBeNull();
    } finally {
      db.close();
    }
  });
});

describe("POST /api/folders", () => {
  it("creates root and nested folders, reports 409 on conflicts and emits files-changed", async () => {
    const root = await post("/api/folders", { path: "", name: "Docs" });
    expect(root.statusCode).toBe(201);
    expect(root.json().entry).toMatchObject({
      name: "Docs",
      path: "Docs",
      kind: "dir",
      size: null,
      share: null,
    });
    const nested = await post("/api/folders", { path: "Docs", name: "sub" });
    expect(nested.statusCode).toBe(201);
    expect(nested.json().entry).toMatchObject({ name: "sub", path: "Docs/sub", kind: "dir" });
    expect((await list()).json().entries.map((e: { name: string }) => e.name)).toEqual(["Docs"]);
    expect((await list("Docs")).json().entries.map((e: { name: string }) => e.name)).toEqual([
      "sub",
    ]);

    const conflict = await post("/api/folders", { path: "", name: "Docs" });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json().error).toEqual({
      code: "conflict",
      message: "A file or folder with that name already exists.",
    });
  });

  it("returns specific 400 messages for invalid names and allows .stored under a real folder", async () => {
    const cases: Array<[string, string]> = [
      ["", "Enter a name."],
      [".", "That name isn't allowed."],
      ["..", "That name isn't allowed."],
      ["a/b", "Names can't contain / or \\"],
      ["a\\b", "Names can't contain / or \\"],
      ["bad\u0001", "That name isn't allowed."],
      ["x".repeat(256), "That name is too long."],
      [".stored", "That name is reserved."],
    ];
    for (const [name, message] of cases) {
      const res = await post("/api/folders", { path: "", name });
      expect(res.statusCode, name).toBe(400);
      expect(res.json().error, name).toEqual({ code: "bad_request", message });
    }

    await post("/api/folders", { path: "", name: "container" });
    const inner = await post("/api/folders", { path: "container", name: ".stored" });
    expect(inner.statusCode).toBe(201);
    expect(inner.json().entry.path).toBe("container/.stored");
  });

  it("rejects missing parents, unauth, forced password change and cross-origin", async () => {
    expect((await post("/api/folders", { path: "missing", name: "x" })).statusCode).toBe(404);
    await write("file.txt", "x");
    expect((await post("/api/folders", { path: "file.txt", name: "x" })).statusCode).toBe(404);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/folders",
          payload: { path: "", name: "x" },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (await post("/api/folders", { path: "", name: "x" }, { origin: "https://evil.example" }))
        .statusCode,
    ).toBe(403);

    const forcedCtx = await createContext({ STORED_ADMIN_PASSWORD: STARTING });
    try {
      const forcedApp = await startApp(forcedCtx);
      const forcedCookie = setCookieValue((await login(forcedApp, STARTING)).headers);
      const forced = await forcedApp.inject({
        method: "POST",
        url: "/api/folders",
        payload: { path: "", name: "x" },
        headers: { cookie: forcedCookie },
      });
      expect(forced.statusCode).toBe(403);
      expect(forced.json().error.code).toBe("password_change_required");
    } finally {
      await disposeContext(forcedCtx);
    }
  });
});

describe("POST /api/files/rename", () => {
  it("renames files and folders, no-ops on the same name, and refuses conflicts/missing", async () => {
    await write("a.txt", "hello");
    await write("folder/child.txt", "world");
    const same = await post("/api/files/rename", { path: "a.txt", newName: "a.txt" });
    expect(same.statusCode).toBe(200);
    expect(same.json().entry).toMatchObject({
      name: "a.txt",
      path: "a.txt",
      kind: "file",
      size: 5,
    });

    const file = await post("/api/files/rename", { path: "a.txt", newName: "b.txt" });
    expect(file.statusCode).toBe(200);
    expect(file.json().entry).toMatchObject({ name: "b.txt", path: "b.txt", size: 5 });
    expect(await lstat(join(ctx.workspaceDir, "a.txt")).catch(() => null)).toBeNull();

    const folder = await post("/api/files/rename", { path: "folder", newName: "docs" });
    expect(folder.statusCode).toBe(200);
    expect(folder.json().entry).toMatchObject({ name: "docs", path: "docs", kind: "dir" });
    expect(await write("b.txt", "x").then(() => true)).toBe(true);
    expect((await post("/api/files/rename", { path: "docs", newName: "b.txt" })).statusCode).toBe(
      409,
    );
    expect(await readFile(join(ctx.workspaceDir, "b.txt"), "utf8")).toBe("x");
    expect((await lstat(join(ctx.workspaceDir, "docs"))).isDirectory()).toBe(true);
    expect((await post("/api/files/rename", { path: "missing", newName: "z" })).statusCode).toBe(
      404,
    );
    for (const [newName, message] of [
      ["", "Enter a name."],
      [".stored", "That name is reserved."],
      ["a/b", "Names can't contain / or \\"],
    ]) {
      const bad = await post("/api/files/rename", { path: "b.txt", newName });
      expect(bad.statusCode).toBe(400);
      expect(bad.json().error.message).toBe(message);
    }
  });

  it("syncs file and descendant folder shares and keeps the token valid", async () => {
    await write("file.txt", "payload");
    await write("box/inner.txt", "inside");
    const sharedFile = await post("/api/shares", { path: "file.txt" });
    expect(sharedFile.statusCode).toBe(201);
    const oldFileUrl = sharedFile.json().share.url as string;
    const token = tokenFrom(oldFileUrl);

    const renamed = await post("/api/files/rename", { path: "file.txt", newName: "renamed.txt" });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json().entry.share.url).toContain(`/s/${token}/renamed-`);
    expect((await app.inject({ method: "GET", url: `/s/${token}/anything.txt` })).body).toBe(
      "payload",
    );

    const sharedInner = await post("/api/shares", { path: "box/inner.txt" });
    expect(sharedInner.statusCode).toBe(201);
    const innerToken = tokenFrom(sharedInner.json().share.url as string);
    const folder = await post("/api/files/rename", { path: "box", newName: "crate" });
    expect(folder.statusCode).toBe(200);
    const crateListing = await list("crate");
    expect(
      (crateListing.json().entries as Array<{ name: string; share: { url: string } | null }>).find(
        (e) => e.name === "inner.txt",
      )?.share?.url,
    ).toContain(`/s/${innerToken}/inner-`);
    expect((await app.inject({ method: "GET", url: `/s/${innerToken}/x.txt` })).body).toBe(
      "inside",
    );
  });

  it("renames symlinks without touching targets and handles case-only renames", async () => {
    await write("target.txt", "original");
    await symlink(join(ctx.workspaceDir, "target.txt"), join(ctx.workspaceDir, "link.txt"), "file");
    const res = await post("/api/files/rename", { path: "link.txt", newName: "alias.txt" });
    expect(res.statusCode).toBe(200);
    expect(res.json().entry.kind).toBe("symlink");
    expect(await readlink(join(ctx.workspaceDir, "alias.txt"))).toBe(
      join(ctx.workspaceDir, "target.txt"),
    );
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/api/files/content?path=alias.txt",
          headers: { cookie },
        })
      ).statusCode,
    ).toBe(404);

    await write("case.txt", "case");
    const caseRes = await post("/api/files/rename", { path: "case.txt", newName: "Case.txt" });
    // Case-insensitive filesystems may report the same inode with different casing.
    const stillOld = await lstat(join(ctx.workspaceDir, "case.txt")).catch(() => null);
    const nowNew = await lstat(join(ctx.workspaceDir, "Case.txt")).catch(() => null);
    if (stillOld !== null && nowNew !== null && stillOld.ino === nowNew.ino) {
      expect(caseRes.statusCode).toBe(200);
    } else if (caseRes.statusCode === 200) {
      expect(stillOld).toBeNull();
      expect(nowNew).not.toBeNull();
    } else {
      expect(caseRes.statusCode).toBe(409);
    }
  });

  it("uses bigint inode identity to refuse conflicting renames without clobbering", async () => {
    const dataDir = join(ctx.root, "rename-inode-data");
    const workspaceDir = join(ctx.root, "rename-inode-ws");
    const db = new StoredDb(dataDir);
    try {
      const workspace = new Workspace(workspaceDir);
      const shares = new ShareService(db, loadConfig({ STORED_DATA_DIR: dataDir }));
      const mutations = new Mutations(workspace, shares, new MutationQueue());
      await writeFile(join(workspaceDir, "source.txt"), "source bytes");
      await writeFile(join(workspaceDir, "target.txt"), "target bytes");

      const sourceStat = await lstat(join(workspaceDir, "source.txt"), { bigint: true });
      const targetStat = await lstat(join(workspaceDir, "target.txt"), { bigint: true });
      expect(sourceStat.dev).toBe(targetStat.dev);
      expect(sourceStat.ino).not.toBe(targetStat.ino);

      await expect(mutations.renameEntry(["source.txt"], "target.txt")).rejects.toMatchObject({
        statusCode: 409,
        code: "conflict",
        message: "A file or folder with that name already exists.",
      });
      expect(await readFile(join(workspaceDir, "target.txt"), "utf8")).toBe("target bytes");
      expect(await readFile(join(workspaceDir, "source.txt"), "utf8")).toBe("source bytes");

      const caseEntry = await mutations.renameEntry(["source.txt"], "Source.txt");
      expect(caseEntry.name).toBe("Source.txt");
      const caseStat = await lstat(join(workspaceDir, "Source.txt"), { bigint: true });
      expect(caseStat.dev).toBe(sourceStat.dev);
      expect(caseStat.ino).toBe(sourceStat.ino);
      expect(await readFile(join(workspaceDir, "Source.txt"), "utf8")).toBe("source bytes");
    } finally {
      db.close();
    }
  });

  it("enforces auth and cross-origin", async () => {
    await write("a.txt", "x");
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/files/rename",
          payload: { path: "a.txt", newName: "b.txt" },
        })
      ).statusCode,
    ).toBe(401);
    const blocked = await post(
      "/api/files/rename",
      { path: "a.txt", newName: "b.txt" },
      { origin: "https://evil.example" },
    );
    expect(blocked.statusCode).toBe(403);
  });
});

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../../src/server/config.js";
import { StoredDb } from "../../src/server/db.js";
import { EventHub } from "../../src/server/events.js";
import { JobService } from "../../src/server/jobs.js";
import { MutationQueue, Mutations } from "../../src/server/mutations.js";
import { registerEventRoutes } from "../../src/server/routes/events.js";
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
const PASSWORD = "events-test-password-2";

let ctx: TestContext;
let app: FastifyInstance;
let cookie: string;

async function write(relPath: string, data: string | Buffer): Promise<string> {
  const abs = join(ctx.workspaceDir, ...relPath.split("/"));
  await mkdir(join(abs, ".."), { recursive: true });
  await writeFile(abs, data);
  return abs;
}

function post(url: string, body: unknown, headers: Record<string, string> = {}) {
  return app.inject({ method: "POST", url, payload: body, headers: { cookie, ...headers } });
}

async function listenUrl(instance: FastifyInstance): Promise<string> {
  await instance.listen({ port: 0, host: "127.0.0.1" });
  const address = instance.server.address();
  if (address === null || typeof address === "string") throw new Error("No listener address.");
  return `http://127.0.0.1:${address.port}`;
}

class StreamReader {
  private buffer = "";
  private readonly frames: string[] = [];
  private readonly waiters: Array<() => void> = [];
  private done = false;

  constructor(private readonly reader: ReadableStreamDefaultReader<Uint8Array>) {
    void this.pump();
  }

  private async pump(): Promise<void> {
    const decoder = new TextDecoder();
    try {
      for (;;) {
        const { value, done } = await this.reader.read();
        if (done) break;
        this.buffer += decoder.decode(value, { stream: true });
        let idx = this.buffer.indexOf("\n\n");
        while (idx !== -1) {
          this.frames.push(this.buffer.slice(0, idx));
          this.buffer = this.buffer.slice(idx + 2);
          this.wake();
          idx = this.buffer.indexOf("\n\n");
        }
      }
    } catch {
      // Aborted by the test.
    } finally {
      this.done = true;
      this.wake();
    }
  }

  private wake(): void {
    const pending = this.waiters.splice(0);
    for (const wake of pending) wake();
  }

  async next(
    predicate: (frame: string) => boolean = () => true,
    timeoutMs = 3000,
  ): Promise<string> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const idx = this.frames.findIndex(predicate);
      if (idx !== -1) return this.frames.splice(idx, 1)[0] ?? "";
      if (this.done) throw new Error("SSE stream ended before expected frame.");
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error("Timed out waiting for SSE frame.");
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, remaining);
        this.waiters.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }

  async close(): Promise<void> {
    await this.reader.cancel().catch(() => {});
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

describe("GET /api/events", () => {
  it("requires auth with a JSON 401 before hijacking", async () => {
    const res = await app.inject({ method: "GET", url: "/api/events" });
    expect(res.statusCode).toBe(401);
    expect(res.headers["content-type"]).toContain("application/json");
    expect(res.json().error).toEqual({ code: "unauthorized", message: "Authentication required." });
  });

  it("sends exact SSE headers and a hello snapshot with existing jobs", async () => {
    await write("a.txt", "hello");
    const started = await post("/api/files/delete", { path: "a.txt" });
    const done = await waitForJob(app, cookie, started.json().job.id);

    const base = await listenUrl(app);
    const controller = new AbortController();
    const response = await fetch(`${base}/api/events`, {
      headers: { cookie },
      signal: controller.signal,
    });
    const reader = new StreamReader(
      response.body?.getReader() as ReadableStreamDefaultReader<Uint8Array>,
    );
    try {
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("text/event-stream; charset=utf-8");
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("x-accel-buffering")).toBe("no");
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(response.headers.get("connection")).toBe("keep-alive");

      const hello = await reader.next((frame) => frame.startsWith("event: hello"));
      const data = JSON.parse(hello.split("data: ", 2)[1] ?? "{}") as { jobs: Job[] };
      expect(data.jobs.map((job) => job.id)).toContain(done.id);
    } finally {
      controller.abort();
      await reader.close();
    }
  });

  it("pushes files-changed for mkdir/rename and job events for copy", async () => {
    const base = await listenUrl(app);
    const controller = new AbortController();
    const response = await fetch(`${base}/api/events`, {
      headers: { cookie },
      signal: controller.signal,
    });
    const reader = new StreamReader(
      response.body?.getReader() as ReadableStreamDefaultReader<Uint8Array>,
    );
    try {
      expect(await reader.next((frame) => frame.startsWith("event: hello"))).toContain(
        "event: hello",
      );

      const folder = await post("/api/folders", { path: "", name: "Docs" });
      expect(folder.statusCode).toBe(201);
      const mkdirEvent = await reader.next((frame) => frame.startsWith("event: files-changed"));
      expect(JSON.parse(mkdirEvent.split("data: ", 2)[1] ?? "{}")).toEqual({ path: "" });

      const renamed = await post("/api/files/rename", { path: "Docs", newName: "Files" });
      expect(renamed.statusCode).toBe(200);
      const renameEvent = await reader.next((frame) => frame.startsWith("event: files-changed"));
      expect(JSON.parse(renameEvent.split("data: ", 2)[1] ?? "{}")).toEqual({ path: "" });

      await write("src.txt", "stream me");
      const share = await post("/api/shares", { path: "src.txt" });
      const token = /\/s\/([0-9A-Za-z]{22})\//.exec(share.json().share.url as string)?.[1];
      await post("/api/folders", { path: "", name: "target" });
      await reader.next((frame) => frame.startsWith("event: files-changed"));

      const copy = await post("/api/files/copy", { path: "src.txt", destination: "target" });
      expect(copy.statusCode).toBe(202);
      const id = copy.json().job.id as string;
      let sawRunning = false;
      let sawDone = false;
      for (let i = 0; i < 20 && !sawDone; i += 1) {
        const frame = await reader.next((value) => value.startsWith("event: job"));
        const job = JSON.parse(frame.split("data: ", 2)[1] ?? "{}") as Job;
        if (job.id !== id) continue;
        if (job.state === "running") sawRunning = true;
        if (job.state === "done") sawDone = true;
      }
      expect(sawRunning || sawDone).toBe(true);
      expect(sawDone).toBe(true);
      const changed = await reader.next(
        (frame) => frame.startsWith("event: files-changed") && frame.includes('"path":"target"'),
      );
      expect(JSON.parse(changed.split("data: ", 2)[1] ?? "{}")).toEqual({ path: "target" });
      for (const line of ctx.logs) {
        if (token) expect(line).not.toContain(token);
      }
    } finally {
      controller.abort();
      await reader.close();
    }
  });

  it("sends heartbeat comments and removes subscribers on client abort", async () => {
    const dataDir = join(ctx.root, "sse-data");
    const workspaceDir = join(ctx.root, "sse-ws");
    const db = new StoredDb(dataDir);
    const workspace = new Workspace(workspaceDir);
    const shares = new ShareService(db, loadConfig({ STORED_DATA_DIR: dataDir }));
    const events = new EventHub();
    const queue = new MutationQueue();
    const mutations = new Mutations(workspace, shares, queue);
    const jobs = new JobService({ db, workspace, mutations, events });
    const instance = Fastify();
    registerEventRoutes(instance, jobs, events, { heartbeatMs: 30 });
    try {
      const base = await listenUrl(instance);
      const controller = new AbortController();
      const response = await fetch(`${base}/api/events`, { signal: controller.signal });
      const reader = new StreamReader(
        response.body?.getReader() as ReadableStreamDefaultReader<Uint8Array>,
      );
      try {
        expect(events.size).toBe(1);
        expect(await reader.next((frame) => frame === ": ping", 1500)).toBe(": ping");
      } finally {
        controller.abort();
        await reader.close();
      }
      const deadline = Date.now() + 1500;
      while (events.size !== 0 && Date.now() < deadline) {
        await new Promise((done) => setTimeout(done, 10));
      }
      expect(events.size).toBe(0);
    } finally {
      await jobs.dispose();
      events.closeAll();
      await instance.close();
      db.close();
    }
  });

  it("closes cleanly while an SSE subscriber is still connected", async () => {
    const dataDir = join(ctx.root, "close-data");
    const workspaceDir = join(ctx.root, "close-ws");
    const db = new StoredDb(dataDir);
    const workspace = new Workspace(workspaceDir);
    const shares = new ShareService(db, loadConfig({ STORED_DATA_DIR: dataDir }));
    const events = new EventHub();
    const queue = new MutationQueue();
    const mutations = new Mutations(workspace, shares, queue);
    const jobs = new JobService({ db, workspace, mutations, events });
    const instance = Fastify();
    instance.addHook("preClose", async () => {
      await jobs.dispose();
      events.closeAll();
    });
    registerEventRoutes(instance, jobs, events, { heartbeatMs: 1000 });
    const base = await listenUrl(instance);
    const response = await fetch(`${base}/api/events`);
    const reader = new StreamReader(
      response.body?.getReader() as ReadableStreamDefaultReader<Uint8Array>,
    );
    try {
      expect(await reader.next((frame) => frame.startsWith("event: hello"))).toContain(
        "event: hello",
      );
      expect(events.size).toBe(1);
      await Promise.race([
        instance.close(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("app.close hung on hijacked SSE")), 3000),
        ),
      ]);
      expect(events.size).toBe(0);
    } finally {
      await reader.close();
      db.close();
    }
  });
});

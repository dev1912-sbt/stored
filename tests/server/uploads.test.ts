import { createHash, randomBytes } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mapUploadError } from "../../src/server/uploads.js";
import { ERROR_CODES } from "../../src/shared/routes.js";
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
const PASSWORD = "uploads-test-password-2";
const BOUNDARY = "----stored-upload-test-boundary";

interface Part {
  name: string;
  filename?: string;
  data: Buffer | string;
  contentType?: string;
}

function multipart(parts: Part[], boundary = BOUNDARY): { contentType: string; payload: Buffer } {
  const chunks: Buffer[] = [];
  for (const part of parts) {
    const filename = part.filename === undefined ? "" : `; filename="${part.filename}"`;
    const contentType =
      part.contentType === undefined ? "" : `Content-Type: ${part.contentType}\r\n`;
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${part.name}"${filename}\r\n${contentType}\r\n`,
        "utf8",
      ),
    );
    chunks.push(Buffer.isBuffer(part.data) ? part.data : Buffer.from(part.data, "utf8"));
    chunks.push(Buffer.from("\r\n"));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    payload: Buffer.concat(chunks),
  };
}

function filePart(filename: string, data: Buffer | string, name = "file"): Part {
  return { name, filename, data, contentType: "application/octet-stream" };
}

async function tmpFiles(): Promise<string[]> {
  const dir = join(ctx.workspaceDir, ".stored", "tmp");
  try {
    return await readdir(dir);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return [];
    throw error;
  }
}

async function waitForTmpEmpty(timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if ((await tmpFiles()).length === 0) return;
    await new Promise((done) => setTimeout(done, 20));
  }
  expect(await tmpFiles()).toEqual([]);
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
    for (const wake of this.waiters.splice(0)) wake();
  }

  async next(predicate: (frame: string) => boolean, timeoutMs = 3000): Promise<string> {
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

let ctx: TestContext;
let app: FastifyInstance;
let cookie: string;

function upload(parts: Part[], query = "", headers: Record<string, string> = {}) {
  const { contentType, payload } = multipart(parts);
  return app.inject({
    method: "POST",
    url: `/api/uploads${query}`,
    headers: { cookie, "content-type": contentType, ...headers },
    payload,
  });
}

async function openSse(
  instance: FastifyInstance,
): Promise<{ reader: StreamReader; close: () => Promise<void> }> {
  const base = await listenUrl(instance);
  const controller = new AbortController();
  const response = await fetch(`${base}/api/events`, {
    headers: { cookie },
    signal: controller.signal,
  });
  const reader = new StreamReader(
    response.body?.getReader() as ReadableStreamDefaultReader<Uint8Array>,
  );
  await reader.next((frame) => frame.startsWith("event: hello"));
  return {
    reader,
    close: async () => {
      controller.abort();
      await reader.close();
    },
  };
}

beforeEach(async () => {
  ctx = await createContext({ STORED_ADMIN_PASSWORD: STARTING });
  app = await startApp(ctx);
  cookie = await fullSessionCookie(app, STARTING, PASSWORD);
});

afterEach(async () => {
  await disposeContext(ctx);
});

describe("POST /api/uploads — success", () => {
  it("stores a root file, returns 201 {entry}, leaves no temp, and emits files-changed", async () => {
    const sse = await openSse(app);
    try {
      const res = await upload([filePart("hello.txt", "hello world")]);
      expect(res.statusCode).toBe(201);
      expect(res.json().entry).toEqual({
        name: "hello.txt",
        path: "hello.txt",
        kind: "file",
        size: 11,
        modifiedAt: expect.any(Number),
        share: null,
      });
      expect(await readFile(join(ctx.workspaceDir, "hello.txt"), "utf8")).toBe("hello world");
      expect(await tmpFiles()).toEqual([]);
      const frame = await sse.reader.next((value) => value.startsWith("event: files-changed"));
      expect(JSON.parse(frame.split("data: ", 2)[1] ?? "{}")).toEqual({ path: "" });
    } finally {
      await sse.close();
    }
  });

  it("stores into a nested directory and emits its path", async () => {
    await app.inject({
      method: "POST",
      url: "/api/folders",
      headers: { cookie },
      payload: { path: "", name: "Docs" },
    });
    const sse = await openSse(app);
    try {
      const res = await upload([filePart("note.md", "# Note")], "?path=Docs");
      expect(res.statusCode).toBe(201);
      expect(res.json().entry).toMatchObject({
        name: "note.md",
        path: "Docs/note.md",
        kind: "file",
        size: 6,
        share: null,
      });
      expect(await readFile(join(ctx.workspaceDir, "Docs", "note.md"), "utf8")).toBe("# Note");
      expect(await tmpFiles()).toEqual([]);
      const frame = await sse.reader.next((value) => value.startsWith("event: files-changed"));
      expect(JSON.parse(frame.split("data: ", 2)[1] ?? "{}")).toEqual({ path: "Docs" });
    } finally {
      await sse.close();
    }
  });

  it("normalizes Unicode filenames to NFC via fetch FormData", async () => {
    const base = await listenUrl(app);
    const form = new FormData();
    form.append(
      "file",
      new Blob(["unicode"], { type: "application/octet-stream" }),
      "cafe\u0301.txt",
    );
    const res = await fetch(`${base}/api/uploads`, {
      method: "POST",
      headers: { cookie },
      body: form,
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { entry: { name: string; path: string } };
    expect(body.entry.name).toBe("caf\u00e9.txt");
    expect(body.entry.path).toBe("caf\u00e9.txt");
    expect(await readFile(join(ctx.workspaceDir, "caf\u00e9.txt"), "utf8")).toBe("unicode");
    expect(await tmpFiles()).toEqual([]);
  });

  it("auto-renames conflicts without touching earlier files", async () => {
    const first = await upload([filePart("a.txt", "one")]);
    const second = await upload([filePart("a.txt", "two")]);
    const third = await upload([filePart("a.txt", "three")]);
    expect([first, second, third].map((res) => res.json().entry.path)).toEqual([
      "a.txt",
      "a (1).txt",
      "a (2).txt",
    ]);
    expect(await readFile(join(ctx.workspaceDir, "a.txt"), "utf8")).toBe("one");
    expect(await readFile(join(ctx.workspaceDir, "a (1).txt"), "utf8")).toBe("two");
    expect(await readFile(join(ctx.workspaceDir, "a (2).txt"), "utf8")).toBe("three");
    expect(await tmpFiles()).toEqual([]);
  });

  it("accepts empty files", async () => {
    const res = await upload([filePart("empty.bin", "")]);
    expect(res.statusCode).toBe(201);
    expect(res.json().entry.size).toBe(0);
    expect(await readFile(join(ctx.workspaceDir, "empty.bin"))).toEqual(Buffer.alloc(0));
    expect(await tmpFiles()).toEqual([]);
  });

  it("streams a 2.5 MiB upload byte-exact", async () => {
    const bytes = randomBytes(2.5 * 1024 * 1024);
    const res = await upload([filePart("big.bin", bytes)]);
    expect(res.statusCode).toBe(201);
    expect(res.json().entry.size).toBe(bytes.length);
    const onDisk = await readFile(join(ctx.workspaceDir, "big.bin"));
    expect(createHash("sha256").update(onDisk).digest("hex")).toBe(
      createHash("sha256").update(bytes).digest("hex"),
    );
    expect(await tmpFiles()).toEqual([]);
  });
});

describe("POST /api/uploads — cap and errors", () => {
  it("enforces STORED_MAX_UPLOAD_BYTES by counted bytes (413 over, 201 at cap)", async () => {
    await disposeContext(ctx);
    ctx = await createContext({
      STORED_ADMIN_PASSWORD: STARTING,
      STORED_MAX_UPLOAD_BYTES: "1024",
    });
    app = await startApp(ctx);
    cookie = await fullSessionCookie(app, STARTING, PASSWORD);

    const exact = await upload([filePart("ok.bin", Buffer.alloc(1024, 0x61))]);
    expect(exact.statusCode).toBe(201);
    expect(exact.json().entry.size).toBe(1024);

    const over = await upload([filePart("too-big.bin", Buffer.alloc(1025, 0x62))]);
    expect(over.statusCode).toBe(413);
    expect(over.json().error).toEqual({
      code: ERROR_CODES.payloadTooLarge,
      message: "This file is larger than the upload limit.",
    });
    expect(await readFile(join(ctx.workspaceDir, "too-big.bin")).catch(() => null)).toBeNull();
    expect(await tmpFiles()).toEqual([]);
  });

  it("delivers a real HTTP 413 JSON for a still-streaming over-cap fetch", async () => {
    await disposeContext(ctx);
    ctx = await createContext({
      STORED_ADMIN_PASSWORD: STARTING,
      STORED_MAX_UPLOAD_BYTES: "1024",
    });
    app = await startApp(ctx);
    cookie = await fullSessionCookie(app, STARTING, PASSWORD);
    const base = await listenUrl(app);
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(3 * 1024 * 1024)]), "huge.bin");
    const res = await fetch(`${base}/api/uploads`, {
      method: "POST",
      headers: { cookie },
      body: form,
    });
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({
      error: {
        code: ERROR_CODES.payloadTooLarge,
        message: "This file is larger than the upload limit.",
      },
    });
    await waitForTmpEmpty();
  });

  it("rejects invalid filenames with the D4 messages and leaves no temp", async () => {
    const cases: Array<[string, string]> = [
      [".stored", "That name is reserved."],
      ["..", "That name isn't allowed."],
      ["a/b.txt", "Names can't contain / or \\"],
      ["a\\b.txt", "Names can't contain / or \\"],
      ["a\u0001.txt", "That name isn't allowed."],
      [`${"x".repeat(300)}.txt`, "That name is too long."],
      ["", "Choose a file to upload."],
    ];
    for (const [filename, message] of cases) {
      const res = await upload([filePart(filename, "data")]);
      expect(res.statusCode, filename).toBe(400);
      expect(res.json().error, filename).toEqual({ code: ERROR_CODES.badRequest, message });
      expect(await tmpFiles(), filename).toEqual([]);
    }
    expect(await readdir(ctx.workspaceDir)).not.toContain(".stored.txt");
  });

  it("rejects missing/wrong/extra file parts and non-multipart bodies", async () => {
    const noFile = await upload([{ name: "note", data: "value" }]);
    expect(noFile.statusCode).toBe(400);
    expect(noFile.json().error.message).toBe("Choose a file to upload.");

    const wrongField = await upload([filePart("x.txt", "data", "upload")]);
    expect(wrongField.statusCode).toBe(400);
    expect(wrongField.json().error.message).toBe('Send the file in a field named "file".');

    const twoFiles = await upload([filePart("first.txt", "one"), filePart("second.txt", "two")]);
    expect(twoFiles.statusCode).toBe(400);
    expect(twoFiles.json().error.message).toBe("Send one file per request.");

    const plain = await app.inject({
      method: "POST",
      url: "/api/uploads",
      headers: { cookie, "content-type": "application/json" },
      payload: { hello: "world" },
    });
    expect(plain.statusCode).toBe(400);
    expect(plain.json().error.message).toBe("Send the file as multipart form data.");
    expect(await tmpFiles()).toEqual([]);
  });

  it("validates destination paths (404 missing/non-dir/.stored, 400 traversal)", async () => {
    await writeFile(join(ctx.workspaceDir, "plain.txt"), "x");
    const cases: Array<[string, number]> = [
      ["?path=missing", 404],
      ["?path=plain.txt", 404],
      ["?path=.stored", 404],
      ["?path=../escape", 400],
      ["?path=/abs", 400],
    ];
    for (const [query, status] of cases) {
      const res = await upload([filePart("x.txt", "data")], query);
      expect(res.statusCode, query).toBe(status);
    }
    expect(await tmpFiles()).toEqual([]);
  });

  it("enforces auth, forced password change and same-origin before parsing the body", async () => {
    const { contentType, payload } = multipart([filePart("x.txt", "data")]);
    const unauth = await app.inject({
      method: "POST",
      url: "/api/uploads",
      headers: { "content-type": contentType },
      payload,
    });
    expect(unauth.statusCode).toBe(401);
    expect(unauth.json().error.code).toBe(ERROR_CODES.unauthorized);

    const forbiddenOrigin = await upload([filePart("x.txt", "data")], "", {
      origin: "https://evil.example",
    });
    expect(forbiddenOrigin.statusCode).toBe(403);
    expect(forbiddenOrigin.json().error.message).toBe("Cross-origin request refused.");

    // Fresh DB: first login leaves must_change_password set.
    await disposeContext(ctx);
    ctx = await createContext({ STORED_ADMIN_PASSWORD: STARTING });
    app = await startApp(ctx);
    const auth = await login(app, STARTING);
    const forcedCookie = setCookieValue(auth.headers);
    const forced = await app.inject({
      method: "POST",
      url: "/api/uploads",
      headers: { cookie: forcedCookie, "content-type": contentType },
      payload,
    });
    expect(forced.statusCode).toBe(403);
    expect(forced.json().error.code).toBe(ERROR_CODES.passwordChangeRequired);
    expect(await tmpFiles()).toEqual([]);
  });

  it("maps ENOSPC to 507 disk_full", () => {
    const enospc = Object.assign(new Error("No space left on device"), { code: "ENOSPC" });
    expect(mapUploadError(enospc)).toMatchObject({
      statusCode: 507,
      code: ERROR_CODES.diskFull,
      message: "Not enough disk space.",
    });
  });
});

describe("POST /api/uploads — aborts and truncated bodies", () => {
  it("cleans up temp on a mid-body client abort", async () => {
    const base = await listenUrl(app);
    const { contentType, payload } = multipart([
      filePart("aborted.bin", Buffer.alloc(64 * 1024, 0x61)),
    ]);
    const cut = Math.floor(payload.length / 2);
    await new Promise<void>((resolve) => {
      const req = httpRequest(`${base}/api/uploads`, {
        method: "POST",
        headers: { cookie, "content-type": contentType, "content-length": String(payload.length) },
      });
      req.on("error", () => resolve());
      req.on("response", (res) => {
        res.resume();
        res.on("end", () => resolve());
      });
      req.write(payload.subarray(0, cut));
      setTimeout(() => {
        req.destroy();
        resolve();
      }, 60);
    });
    await waitForTmpEmpty();
    expect(await readdir(ctx.workspaceDir)).not.toContain("aborted.bin");
  });

  it("cleans up temp on a truncated body (shorter than Content-Length)", async () => {
    const base = await listenUrl(app);
    const { contentType, payload } = multipart([filePart("short.bin", Buffer.alloc(4096, 0x61))]);
    await new Promise<void>((resolve) => {
      const req = httpRequest(`${base}/api/uploads`, {
        method: "POST",
        headers: {
          cookie,
          "content-type": contentType,
          "content-length": String(payload.length + 100),
        },
      });
      req.on("error", () => resolve());
      req.on("response", (res) => {
        res.resume();
        res.on("end", () => resolve());
      });
      req.end(payload.subarray(0, payload.length - 20));
      // Force the socket EOF while Content-Length still promises more bytes.
      setTimeout(() => req.socket?.end(), 80);
    });
    await waitForTmpEmpty();
    expect(await readdir(ctx.workspaceDir)).not.toContain("short.bin");
  });
});

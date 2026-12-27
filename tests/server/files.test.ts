import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { mkdir, open, stat, symlink, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sendRawFile } from "../../src/server/raw.js";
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
const PASSWORD = "files-test-password-2";
const RAW_HEADERS = [
  "content-type",
  "content-length",
  "accept-ranges",
  "etag",
  "last-modified",
  "cache-control",
  "referrer-policy",
  "x-content-type-options",
  "x-accel-buffering",
  "content-security-policy",
  "content-disposition",
];

let ctx: TestContext;
let app: FastifyInstance;
let cookie: string;

function url(base: string, path: string, extra = ""): string {
  return `${base}?path=${encodeURIComponent(path)}${extra}`;
}

function get(path: string, extra = "", headers: Record<string, string> = {}) {
  return app.inject({
    method: "GET",
    url: url("/api/files/content", path, extra),
    headers: { cookie, ...headers },
  });
}

function head(path: string, extra = "", headers: Record<string, string> = {}) {
  return app.inject({
    method: "HEAD",
    url: url("/api/files/content", path, extra),
    headers: { cookie, ...headers },
  });
}

function list(path?: string) {
  return app.inject({
    method: "GET",
    url: path === undefined ? "/api/files" : `/api/files?path=${encodeURIComponent(path)}`,
    headers: { cookie },
  });
}

function expectedEtag(name: string, size: number, mtimeMs: number): string {
  const digest = createHash("sha256")
    .update(`${name}\0${size}\0${Math.trunc(mtimeMs)}`)
    .digest("hex");
  return `"${digest.slice(0, 16)}"`;
}

async function write(relPath: string, data: string | Buffer): Promise<string> {
  const abs = join(ctx.workspaceDir, ...relPath.split("/"));
  await mkdir(join(abs, ".."), { recursive: true });
  await writeFile(abs, data);
  return abs;
}

function assertRawHeaders(res: { headers: Record<string, unknown> }): void {
  for (const header of RAW_HEADERS) {
    expect(res.headers[header], header).toBeDefined();
  }
  expect(res.headers["accept-ranges"]).toBe("bytes");
  expect(res.headers["cache-control"]).toBe("private, no-store");
  expect(res.headers["referrer-policy"]).toBe("no-referrer");
  expect(res.headers["x-content-type-options"]).toBe("nosniff");
  expect(res.headers["x-accel-buffering"]).toBe("no");
  expect(res.headers["content-security-policy"]).toBe(
    "sandbox; default-src 'none'; base-uri 'none'; form-action 'none'",
  );
  expect(res.headers["content-encoding"]).toBeUndefined();
  expect(res.headers.etag).toMatch(/^"[0-9a-f]{16}"$/);
}

beforeEach(async () => {
  ctx = await createContext({ STORED_ADMIN_PASSWORD: STARTING });
  app = await startApp(ctx);
  cookie = await fullSessionCookie(app, STARTING, PASSWORD);
});

afterEach(async () => {
  await disposeContext(ctx);
});

describe("GET /api/files", () => {
  it("returns the root listing with sorted entries, parent/path, kinds and share:null", async () => {
    await write("b.txt", "hello");
    await write("a folder/note.md", "abc");
    await write(".env", "x");
    await write(".stored/secret.txt", "hidden");
    await mkdir(join(ctx.workspaceDir, "Zebra"));
    await symlink(join(ctx.workspaceDir, "b.txt"), join(ctx.workspaceDir, "link.txt"), "file");

    const root = await list();
    expect(root.statusCode).toBe(200);
    const body = root.json();
    expect(body.path).toBe("");
    expect(body.parent).toBeNull();
    expect(body.entries.map((e: { name: string }) => e.name)).toEqual(
      [".env", "Zebra", "a folder", "b.txt", "link.txt"].sort((a, b) => a.localeCompare(b, "en")),
    );
    expect(body.entries.find((e: { name: string }) => e.name === ".stored")).toBeUndefined();
    expect(body.entries.find((e: { name: string }) => e.name === "b.txt")).toMatchObject({
      name: "b.txt",
      path: "b.txt",
      kind: "file",
      size: 5,
      modifiedAt: expect.any(Number),
      share: null,
    });
    expect(body.entries.find((e: { name: string }) => e.name === "Zebra")).toMatchObject({
      kind: "dir",
      size: null,
      modifiedAt: expect.any(Number),
      share: null,
    });
    expect(body.entries.find((e: { name: string }) => e.name === "link.txt")).toMatchObject({
      kind: "symlink",
      size: null,
      share: null,
    });

    const nested = await list("a folder");
    expect(nested.statusCode).toBe(200);
    expect(nested.json()).toMatchObject({
      path: "a folder",
      parent: "",
      entries: [
        {
          name: "note.md",
          path: "a folder/note.md",
          kind: "file",
          size: 3,
          share: null,
        },
      ],
    });
  });

  it("rejects invalid paths with 400 and missing/file-as-folder/.stored with 404", async () => {
    await write("a.txt", "x");
    await write(".stored/secret.txt", "hidden");
    await write("folder/.stored/ok.txt", "ok");
    for (const bad of ["a/../b", "/etc", "a//b", "a/", "a\\b", "a/\0b", "a/\u0001b", ".", ".."]) {
      expect((await list(bad)).statusCode, bad).toBe(400);
    }
    expect((await list("missing")).statusCode).toBe(404);
    expect((await list("a.txt")).statusCode).toBe(404);
    expect((await list(".stored")).statusCode).toBe(404);
    expect((await list("folder/.stored")).statusCode).toBe(200);
  });

  it("enforces auth and forced password change", async () => {
    expect((await app.inject({ method: "GET", url: "/api/files" })).statusCode).toBe(401);
    expect(
      (await app.inject({ method: "GET", url: url("/api/files/content", "a.txt") })).statusCode,
    ).toBe(401);

    const forcedCtx = await createContext({ STORED_ADMIN_PASSWORD: STARTING });
    try {
      const forcedApp = await startApp(forcedCtx);
      const forcedCookie = setCookieValue((await login(forcedApp, STARTING)).headers);
      const forcedList = await forcedApp.inject({
        method: "GET",
        url: "/api/files",
        headers: { cookie: forcedCookie },
      });
      expect(forcedList.statusCode).toBe(403);
      expect(forcedList.json().error.code).toBe("password_change_required");
      const forcedContent = await forcedApp.inject({
        method: "GET",
        url: url("/api/files/content", "a.txt"),
        headers: { cookie: forcedCookie },
      });
      expect(forcedContent.statusCode).toBe(403);
      expect(forcedContent.json().error.code).toBe("password_change_required");
    } finally {
      await disposeContext(forcedCtx);
    }
  });
});

describe("GET|HEAD /api/files/content", () => {
  it("serves full inline passive files with all raw headers and exact ETag", async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const pngPath = await write("pic.png", png);
    await write("notes.txt", "hello");
    await write("data.json", "{}");
    const { size, mtimeMs } = await stat(pngPath);

    const res = await get("pic.png", "&disposition=inline");
    expect(res.statusCode).toBe(200);
    assertRawHeaders(res);
    expect(res.headers["content-type"]).toBe("image/png");
    expect(res.headers["content-length"]).toBe(String(png.length));
    expect(res.headers.etag).toBe(expectedEtag("pic.png", size, mtimeMs));
    expect(res.headers["content-disposition"]).toBe(
      "inline; filename=\"pic.png\"; filename*=UTF-8''pic.png",
    );
    expect(res.rawPayload).toEqual(png);

    expect((await get("notes.txt", "&disposition=inline")).headers["content-type"]).toBe(
      "text/plain; charset=utf-8",
    );
    expect((await get("data.json", "&disposition=inline")).headers["content-type"]).toBe(
      "application/json",
    );
  });

  it("enforces the inline allowlist and default attachment disposition", async () => {
    await write("page.html", "<script>alert(1)</script>");
    await write("pic.png", "png-bytes");

    const denied = await get("page.html", "&disposition=inline");
    expect(denied.statusCode).toBe(415);
    expect(denied.json().error.code).toBe("unsupported_media_type");

    const attached = await get("page.html", "&disposition=attachment");
    expect(attached.statusCode).toBe(200);
    assertRawHeaders(attached);
    expect(attached.headers["content-type"]).toBe("application/octet-stream");
    expect(attached.headers["content-disposition"]).toContain('attachment; filename="page.html"');
    expect(attached.body).toBe("<script>alert(1)</script>");

    const defaultDisp = await get("page.html");
    expect(defaultDisp.statusCode).toBe(200);
    expect(defaultDisp.headers["content-disposition"]).toContain("attachment");

    const imageAttached = await get("pic.png");
    expect(imageAttached.statusCode).toBe(200);
    expect(imageAttached.headers["content-type"]).toBe("image/png");
    expect(imageAttached.headers["content-disposition"]).toContain("attachment");

    expect((await get("pic.png", "&disposition=bad")).statusCode).toBe(400);
    expect((await get("", "&disposition=inline")).statusCode).toBe(400);
  });

  it("supports single ranges, 416, ignored multi/malformed ranges and HEAD parity", async () => {
    await write("data.bin", "0123456789");

    const closed = await get("data.bin", "", { range: "bytes=2-5" });
    expect(closed.statusCode).toBe(206);
    expect(closed.headers["content-range"]).toBe("bytes 2-5/10");
    expect(closed.headers["content-length"]).toBe("4");
    expect(closed.body).toBe("2345");

    const open = await get("data.bin", "", { range: "bytes=7-" });
    expect(open.statusCode).toBe(206);
    expect(open.headers["content-range"]).toBe("bytes 7-9/10");
    expect(open.body).toBe("789");

    const suffix = await get("data.bin", "", { range: "bytes=-3" });
    expect(suffix.statusCode).toBe(206);
    expect(suffix.headers["content-range"]).toBe("bytes 7-9/10");
    expect(suffix.body).toBe("789");

    const clamped = await get("data.bin", "", { range: "bytes=0-999" });
    expect(clamped.statusCode).toBe(206);
    expect(clamped.headers["content-range"]).toBe("bytes 0-9/10");
    expect(clamped.body).toBe("0123456789");

    for (const bad of ["bytes=10-20", "bytes=5-2", "bytes=-0", "bytes=0-1,2-3"]) {
      if (bad === "bytes=0-1,2-3") {
        const multi = await get("data.bin", "", { range: bad });
        expect(multi.statusCode, bad).toBe(200);
        expect(multi.body).toBe("0123456789");
      } else {
        const unsat = await get("data.bin", "", { range: bad });
        expect(unsat.statusCode, bad).toBe(416);
        expect(unsat.headers["content-range"]).toBe("bytes */10");
        expect(unsat.body).toBe("");
      }
    }
    for (const ignored of ["bytes=abc", "items=0-1", "bytes=-"]) {
      const res = await get("data.bin", "", { range: ignored });
      expect(res.statusCode, ignored).toBe(200);
      expect(res.body).toBe("0123456789");
    }

    const fullHead = await head("data.bin");
    const fullGet = await get("data.bin");
    expect(fullHead.statusCode).toBe(200);
    expect(fullHead.body).toBe("");
    expect(fullHead.headers["content-length"]).toBe("10");
    for (const h of RAW_HEADERS) {
      expect(fullHead.headers[h], h).toEqual(fullGet.headers[h]);
    }

    const rangeHead = await head("data.bin", "", { range: "bytes=1-4" });
    expect(rangeHead.statusCode).toBe(206);
    expect(rangeHead.body).toBe("");
    expect(rangeHead.headers["content-range"]).toBe("bytes 1-4/10");
    expect(rangeHead.headers["content-length"]).toBe("4");
  });

  it("handles 0-byte files with and without Range", async () => {
    await write("empty.txt", "");
    const full = await get("empty.txt");
    expect(full.statusCode).toBe(200);
    expect(full.headers["content-length"]).toBe("0");
    expect(full.body).toBe("");
    const ranged = await get("empty.txt", "", { range: "bytes=0-" });
    expect(ranged.statusCode).toBe(416);
    expect(ranged.headers["content-range"]).toBe("bytes */0");
  });

  it("handles If-None-Match and ETag changes when mtime changes", async () => {
    const file = await write("notes.txt", "version 1");
    const first = await get("notes.txt", "&disposition=inline");
    const etag = first.headers.etag as string;

    const notModified = await get("notes.txt", "&disposition=inline", { "if-none-match": etag });
    expect(notModified.statusCode).toBe(304);
    expect(notModified.body).toBe("");
    expect(notModified.headers.etag).toBe(etag);
    expect(notModified.headers["cache-control"]).toBe("private, no-store");
    expect(notModified.headers["last-modified"]).toBe(first.headers["last-modified"]);

    const weak = await get("notes.txt", "&disposition=inline", { "if-none-match": `W/${etag}` });
    expect(weak.statusCode).toBe(304);
    const star = await get("notes.txt", "&disposition=inline", { "if-none-match": "*" });
    expect(star.statusCode).toBe(304);
    const changed = await get("notes.txt", "&disposition=inline", {
      "if-none-match": '"0000000000000000"',
    });
    expect(changed.statusCode).toBe(200);

    const newTime = new Date("2026-01-01T00:00:00.000Z");
    await utimes(file, newTime, newTime);
    const after = await get("notes.txt", "&disposition=inline");
    expect(after.headers.etag).not.toBe(etag);
    expect(after.headers.etag).toBe(expectedEtag("notes.txt", 9, newTime.getTime()));
  });

  it("encodes unicode and quote filenames in Content-Disposition", async () => {
    // Windows forbids `"` in real filenames, so exercise raw responder with a synthetic name too.
    const name = "café (1).txt";
    await write(name, "hello");
    const real = await get(name, "&disposition=inline");
    expect(real.statusCode).toBe(200);
    expect(real.headers["content-disposition"]).toBe(
      "inline; filename=\"caf_ (1).txt\"; filename*=UTF-8''caf%C3%A9%20%281%29.txt",
    );

    await write("probe.bin", "hello");
    const probeApp = await startApp(ctx, {}, (instance) => {
      instance.get("/__raw-probe", async (request, reply) => {
        const handle = await open(join(ctx.workspaceDir, "probe.bin"), constants.O_RDONLY);
        const st = await handle.stat();
        return sendRawFile(
          request,
          reply,
          {
            handle,
            name: 'café "naïve" (1)*.txt',
            size: st.size,
            mtimeMs: st.mtimeMs,
          },
          { disposition: "inline" },
        );
      });
    });
    const res = await probeApp.inject({ method: "GET", url: "/__raw-probe" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-disposition"]).toBe(
      "inline; filename=\"caf_ _na_ve_ (1)*.txt\"; filename*=UTF-8''caf%C3%A9%20%22na%C3%AFve%22%20%281%29%2A.txt",
    );
  });

  it("round-trips ~1.5 MB binary byte-exact without content-encoding", async () => {
    const bytes = Buffer.allocUnsafe(1_500_000);
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = (i * 31 + 7) % 256;
    await write("big.bin", bytes);

    const full = await get("big.bin");
    expect(full.statusCode).toBe(200);
    expect(full.headers["content-length"]).toBe(String(bytes.length));
    expect(full.headers["content-encoding"]).toBeUndefined();
    expect(full.rawPayload).toEqual(bytes);

    const part = await get("big.bin", "", { range: "bytes=100000-100999" });
    expect(part.statusCode).toBe(206);
    expect(part.rawPayload).toEqual(bytes.subarray(100000, 101000));
  });

  it("returns 404 for missing, directory, symlink and .stored paths", async () => {
    await mkdir(join(ctx.workspaceDir, "dir"));
    await write("real.txt", "secret");
    await write(".stored/secret.txt", "hidden");
    await symlink(join(ctx.workspaceDir, "real.txt"), join(ctx.workspaceDir, "link.txt"), "file");
    await symlink(join(ctx.workspaceDir, "dir"), join(ctx.workspaceDir, "linkDir"), "dir");

    for (const path of [
      "missing.txt",
      "dir",
      "link.txt",
      "linkDir/real.txt",
      ".stored/secret.txt",
    ]) {
      expect((await get(path)).statusCode, path).toBe(404);
    }
  });
});

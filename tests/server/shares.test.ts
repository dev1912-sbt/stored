import { createHash } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../../src/server/config.js";
import { StoredDb } from "../../src/server/db.js";
import {
  extForName,
  mintToken,
  ShareService,
  shareUrl,
  sixHex,
  slugForName,
} from "../../src/server/shares.js";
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
const PASSWORD = "shares-test-password-2";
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

function post(path: string, headers: Record<string, string> = {}) {
  return app.inject({
    method: "POST",
    url: "/api/shares",
    payload: { path },
    headers: { cookie, ...headers },
  });
}

function del(path: string, headers: Record<string, string> = {}) {
  return app.inject({
    method: "DELETE",
    url: url("/api/shares", path),
    headers: { cookie, ...headers },
  });
}

function list(path?: string, headers: Record<string, string> = {}) {
  return app.inject({
    method: "GET",
    url: path === undefined ? "/api/files" : `/api/files?path=${encodeURIComponent(path)}`,
    headers: { cookie, ...headers },
  });
}

async function write(relPath: string, data: string | Buffer): Promise<string> {
  const abs = join(ctx.workspaceDir, ...relPath.split("/"));
  await mkdir(join(abs, ".."), { recursive: true });
  await writeFile(abs, data);
  return abs;
}

function tokenFrom(res: { json(): { share: { url: string } } }): string {
  const match = /\/s\/([0-9A-Za-z]{22})\//.exec(res.json().share.url);
  if (match?.[1] === undefined) throw new Error(`no token in URL: ${res.json().share.url}`);
  return match[1];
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

function assertPlain404(res: {
  statusCode: number;
  headers: Record<string, unknown>;
  body: string;
}): void {
  expect(res.statusCode).toBe(404);
  expect(res.headers["content-type"]).toBe("text/plain; charset=utf-8");
  expect(res.body).toBe("Not found");
  expect(res.headers["content-disposition"]).toBeUndefined();
}

beforeEach(async () => {
  ctx = await createContext({ STORED_ADMIN_PASSWORD: STARTING });
  app = await startApp(ctx);
  cookie = await fullSessionCookie(app, STARTING, PASSWORD);
});

afterEach(async () => {
  await disposeContext(ctx);
});

describe("share token, slug, ext and URL units", () => {
  it("mints 22-char base62 tokens with 128 bits of entropy", () => {
    const tokens = new Set<string>();
    for (let i = 0; i < 100; i += 1) {
      const token = mintToken();
      expect(token).toMatch(/^[0-9A-Za-z]{22}$/);
      tokens.add(token);
    }
    expect(tokens.size).toBe(100);
  });

  it("derives safe slugs, stripping diacritics, collapsing symbols and truncating", () => {
    expect(slugForName("My File (1).PDF")).toBe("my-file-1");
    expect(slugForName("Résumé été.pdf")).toBe("resume-ete");
    expect(slugForName("archive.tar.gz")).toBe("archive-tar");
    expect(slugForName(".env")).toBe("env");
    expect(slugForName("!!!")).toBe("file");
    expect(slugForName("日本語.txt")).toBe("file");
    const long = `${"a".repeat(47)}-suffix.txt`;
    const slug = slugForName(long);
    expect(slug.length).toBeLessThanOrEqual(48);
    expect(slug.endsWith("-")).toBe(false);
    expect(slug).toBe("a".repeat(47));
  });

  it("keeps only short alphanumeric lowercase extensions", () => {
    expect(extForName("A.PDF")).toBe("pdf");
    expect(extForName("x.toolongext1")).toBe("");
    expect(extForName(".env")).toBe("");
    expect(extForName("archive.tar.gz")).toBe("gz");
  });

  it("builds canonical URLs with sha256(token)[:6] and omits invalid extensions", () => {
    const token = mintToken();
    const hash6 = createHash("sha256").update(token).digest("hex").slice(0, 6);
    expect(hash6).toBe(sixHex(token));
    expect(shareUrl("https://f.example", token, "My File (1).PDF")).toBe(
      `https://f.example/s/${token}/my-file-1-${hash6}.pdf`,
    );
    const noExt = shareUrl("https://f.example", token, ".env");
    expect(noExt).toBe(`https://f.example/s/${token}/env-${hash6}`);
    expect(noExt.split("/").pop()).not.toContain(".");
  });
});

describe("POST /api/shares", () => {
  it("creates once, returns the same URL on repeat, and preserves the request port", async () => {
    await write("notes.txt", "hello");
    const headers = { cookie, host: "files.local:4381" };
    const first = await post("notes.txt", headers);
    expect(first.statusCode).toBe(201);
    const url = first.json().share.url as string;
    expect(url.startsWith(`http://files.local:4381/s/${tokenFrom(first)}/`)).toBe(true);

    const second = await post("notes.txt", headers);
    expect(second.statusCode).toBe(200);
    expect(second.json()).toEqual(first.json());
  });

  it("uses STORED_PUBLIC_URL when configured", async () => {
    await write("notes.txt", "hello");
    const pubCtx = await createContext({
      STORED_ADMIN_PASSWORD: STARTING,
      STORED_PUBLIC_URL: "https://files.example/",
    });
    try {
      const pubApp = await startApp(pubCtx);
      const pubCookie = await fullSessionCookie(pubApp, STARTING, PASSWORD);
      await mkdir(join(pubCtx.workspaceDir, "sub"), { recursive: true });
      await writeFile(join(pubCtx.workspaceDir, "notes.txt"), "hello");
      const created = await pubApp.inject({
        method: "POST",
        url: "/api/shares",
        payload: { path: "notes.txt" },
        headers: { cookie: pubCookie, host: "internal.local:3000" },
      });
      expect(created.statusCode).toBe(201);
      expect(created.json().share.url).toMatch(/^https:\/\/files\.example\/s\//);
    } finally {
      await disposeContext(pubCtx);
    }
  });

  it("rejects folders, missing, .stored, bad paths and symlinks", async () => {
    await write("a.txt", "x");
    await write(".stored/secret.txt", "hidden");
    await mkdir(join(ctx.workspaceDir, "folder"));
    await write("folder/child.txt", "y");
    const symlink = (await import("node:fs/promises")).symlink;
    await symlink(join(ctx.workspaceDir, "a.txt"), join(ctx.workspaceDir, "link.txt"), "file");

    const folder = await post("folder");
    expect(folder.statusCode).toBe(400);
    expect(folder.json().error.code).toBe("bad_request");
    expect(folder.json().error.message).toBe("Only files can be shared.");

    expect((await post("missing.txt")).statusCode).toBe(404);
    expect((await post(".stored/secret.txt")).statusCode).toBe(404);
    expect((await post("link.txt")).statusCode).toBe(404);
    for (const bad of ["", "/a.txt", "a/../b", "a//b", "a.txt/", "a\\b", "."]) {
      expect((await post(bad)).statusCode, bad).not.toBe(201);
    }
  });

  it("enforces auth and forced password change", async () => {
    await write("a.txt", "x");
    expect(
      (await app.inject({ method: "POST", url: "/api/shares", payload: { path: "a.txt" } }))
        .statusCode,
    ).toBe(401);

    const forcedCtx = await createContext({ STORED_ADMIN_PASSWORD: STARTING });
    try {
      const forcedApp = await startApp(forcedCtx);
      const forcedCookie = setCookieValue((await login(forcedApp, STARTING)).headers);
      const forced = await forcedApp.inject({
        method: "POST",
        url: "/api/shares",
        payload: { path: "a.txt" },
        headers: { cookie: forcedCookie },
      });
      expect(forced.statusCode).toBe(403);
      expect(forced.json().error.code).toBe("password_change_required");
    } finally {
      await disposeContext(forcedCtx);
    }
  });
});

describe("DELETE /api/shares", () => {
  it("is idempotent and immediately revokes the public link", async () => {
    await write("notes.txt", "hello");
    const created = await post("notes.txt");
    expect(created.statusCode).toBe(201);
    const token = tokenFrom(created);
    expect(
      (await app.inject({ method: "GET", url: `/s/${token}/notes-abc123.txt` })).statusCode,
    ).toBe(200);

    expect((await del("notes.txt")).statusCode).toBe(204);
    expect((await del("notes.txt")).statusCode).toBe(204);
    expect((await del("missing.txt")).statusCode).toBe(204);
    assertPlain404(await app.inject({ method: "GET", url: `/s/${token}/notes-abc123.txt` }));
  });

  it("validates the path and requires auth", async () => {
    expect((await del("a/../b")).statusCode).toBe(400);
    expect((await app.inject({ method: "DELETE", url: "/api/shares?path=a.txt" })).statusCode).toBe(
      401,
    );
    expect(
      (await app.inject({ method: "DELETE", url: "/api/shares", headers: { cookie } })).statusCode,
    ).toBe(400);
  });
});

describe("GET /api/files share enrichment", () => {
  it("populates share.url only for shared files and reflects publicUrl", async () => {
    await write("sub/a.txt", "hello");
    await write("sub/b.txt", "world");
    await mkdir(join(ctx.workspaceDir, "sub", "dir"));
    const created = await post("sub/a.txt");
    const listing = await list("sub");
    expect(listing.statusCode).toBe(200);
    const entries = listing.json().entries as Array<{
      name: string;
      share: { url: string } | null;
    }>;
    expect(entries.find((e) => e.name === "a.txt")?.share).toEqual({
      url: created.json().share.url,
    });
    expect(entries.find((e) => e.name === "b.txt")?.share).toBeNull();
    expect(entries.find((e) => e.name === "dir")?.share).toBeNull();

    await del("sub/a.txt");
    const after = await list("sub");
    expect(
      (after.json().entries as Array<{ name: string; share: unknown }>).find(
        (e) => e.name === "a.txt",
      )?.share,
    ).toBeNull();

    const pubCtx = await createContext({
      STORED_ADMIN_PASSWORD: STARTING,
      STORED_PUBLIC_URL: "https://files.example",
    });
    try {
      const pubApp = await startApp(pubCtx);
      const pubCookie = await fullSessionCookie(pubApp, STARTING, PASSWORD);
      await mkdir(join(pubCtx.workspaceDir, "sub"), { recursive: true });
      await writeFile(join(pubCtx.workspaceDir, "sub", "a.txt"), "hello");
      await writeFile(join(pubCtx.workspaceDir, "sub", "b.txt"), "world");
      const pubCreated = await pubApp.inject({
        method: "POST",
        url: "/api/shares",
        payload: { path: "sub/a.txt" },
        headers: { cookie: pubCookie },
      });
      const pubToken = tokenFrom(pubCreated);
      const pubListing = await pubApp.inject({
        method: "GET",
        url: "/api/files?path=sub",
        headers: { cookie: pubCookie },
      });
      const entry = (
        pubListing.json().entries as Array<{ name: string; share: { url: string } }>
      ).find((e) => e.name === "a.txt");
      expect(entry?.share.url).toBe(
        `https://files.example/s/${pubToken}/${slugForName("a.txt")}-${sixHex(pubToken)}.txt`,
      );
    } finally {
      await disposeContext(pubCtx);
    }
  });
});

describe("public GET|HEAD /s/…", () => {
  it("serves raw bytes with canonical, wrong or missing slug, plus HEAD and Range parity", async () => {
    const bytes = Buffer.from("hello share world");
    await write("notes.txt", bytes);
    const created = await post("notes.txt");
    const token = tokenFrom(created);
    const canonical = created.json().share.url as string;
    const slug = canonical.split("/").pop() as string;

    const full = await app.inject({ method: "GET", url: `/s/${token}/${slug}` });
    expect(full.statusCode).toBe(200);
    assertRawHeaders(full);
    expect(full.headers["content-type"]).toBe("text/plain; charset=utf-8");
    expect(full.headers["content-disposition"]).toContain('inline; filename="notes.txt"');
    expect(full.headers["content-length"]).toBe(String(bytes.length));
    expect(full.rawPayload).toEqual(bytes);

    const wrongSlug = await app.inject({ method: "GET", url: `/s/${token}/anything-else.bin` });
    expect(wrongSlug.statusCode).toBe(200);
    expect(wrongSlug.rawPayload).toEqual(bytes);

    const noSlug = await app.inject({ method: "GET", url: `/s/${token}` });
    expect(noSlug.statusCode).toBe(200);
    expect(noSlug.rawPayload).toEqual(bytes);

    const head = await app.inject({ method: "HEAD", url: `/s/${token}/${slug}` });
    expect(head.statusCode).toBe(200);
    expect(head.body).toBe("");
    expect(head.headers["content-length"]).toBe(String(bytes.length));
    for (const header of RAW_HEADERS) {
      expect(head.headers[header], header).toEqual(full.headers[header]);
    }

    const range = await app.inject({
      method: "GET",
      url: `/s/${token}/${slug}`,
      headers: { range: "bytes=0-4" },
    });
    expect(range.statusCode).toBe(206);
    expect(range.headers["content-range"]).toBe(`bytes 0-4/${bytes.length}`);
    expect(range.body).toBe("hello");

    const unsat = await app.inject({
      method: "GET",
      url: `/s/${token}/${slug}`,
      headers: { range: "bytes=999999-" },
    });
    expect(unsat.statusCode).toBe(416);
    expect(unsat.headers["content-range"]).toBe(`bytes */${bytes.length}`);

    const etag = full.headers.etag as string;
    const notModified = await app.inject({
      method: "GET",
      url: `/s/${token}/${slug}`,
      headers: { "if-none-match": etag },
    });
    expect(notModified.statusCode).toBe(304);
    expect(notModified.headers.etag).toBe(etag);
  });

  it("inlines passive types and forces attachment for active/unknown types", async () => {
    await write("pic.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]));
    await write("page.html", "<script>alert(1)</script>");
    await write("icon.svg", "<svg onload=alert(1)/>");

    const png = tokenFrom(await post("pic.png"));
    const pngRes = await app.inject({ method: "GET", url: `/s/${png}/pic.png` });
    expect(pngRes.statusCode).toBe(200);
    expect(pngRes.headers["content-type"]).toBe("image/png");
    expect(pngRes.headers["content-disposition"]).toContain("inline;");

    for (const name of ["page.html", "icon.svg"]) {
      const token = tokenFrom(await post(name));
      const res = await app.inject({ method: "GET", url: `/s/${token}/x.bin` });
      expect(res.statusCode).toBe(200);
      expect(res.headers["content-type"]).toBe("application/octet-stream");
      expect(res.headers["content-disposition"]).toContain("attachment;");
      expect(res.headers["content-security-policy"]).toBeDefined();
      expect(res.headers["x-content-type-options"]).toBe("nosniff");
    }
  });

  it("returns identical plain 404 for unknown, revoked, renamed and malformed share URLs", async () => {
    await write("notes.txt", "hello");
    const created = await post("notes.txt");
    const token = tokenFrom(created);
    const slug = (created.json().share.url as string).split("/").pop();

    await del("notes.txt");
    const revoked = await app.inject({
      method: "GET",
      url: `/s/${token}/${slug}`,
      headers: { accept: "text/html" },
    });
    const unknown = await app.inject({
      method: "GET",
      url: `/s/${mintToken()}/notes-123456.txt`,
      headers: { accept: "text/html" },
    });
    const badShape = await app.inject({
      method: "GET",
      url: "/s/short/notes-123456.txt",
      headers: { accept: "text/html" },
    });
    for (const res of [revoked, unknown, badShape]) {
      assertPlain404(res);
      expect(res.body).not.toContain("stored-test-marker");
    }

    const renamedPost = await post("notes.txt");
    const renamedToken = tokenFrom(renamedPost);
    const renamedSlug = (renamedPost.json().share.url as string).split("/").pop();
    await rename(join(ctx.workspaceDir, "notes.txt"), join(ctx.workspaceDir, "moved.txt"));
    assertPlain404(await app.inject({ method: "GET", url: `/s/${renamedToken}/${renamedSlug}` }));

    assertPlain404(await app.inject({ method: "GET", url: "/s" }));
    assertPlain404(await app.inject({ method: "GET", url: "/s/a/b/c" }));
    assertPlain404(await app.inject({ method: "POST", url: `/s/${renamedToken}/x` }));
  });

  it("never logs share tokens from valid, unknown or revoked requests", async () => {
    await write("notes.txt", "hello");
    const created = await post("notes.txt");
    const token = tokenFrom(created);
    const slug = (created.json().share.url as string).split("/").pop();
    const unknown = mintToken();

    expect((await app.inject({ method: "GET", url: `/s/${token}/${slug}` })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: `/s/${unknown}/x.txt` })).statusCode).toBe(404);
    await del("notes.txt");
    assertPlain404(await app.inject({ method: "GET", url: `/s/${token}/${slug}` }));

    for (const line of ctx.logs) {
      expect(line).not.toContain(token);
      expect(line).not.toContain(unknown);
    }
    expect(ctx.logs.some((line) => line.includes(`/s/${token}`))).toBe(false);
  });
});

describe("shares under a public path prefix", () => {
  it("builds prefixed URLs, lists them, and serves raw bytes only under the prefix", async () => {
    const pubCtx = await createContext({
      STORED_ADMIN_PASSWORD: STARTING,
      STORED_PUBLIC_URL: "https://files.example/stored/",
    });
    try {
      const pubApp = await startApp(pubCtx);
      const pubCookie = await fullSessionCookie(pubApp, STARTING, PASSWORD, "/stored");
      await mkdir(join(pubCtx.workspaceDir, "sub"), { recursive: true });
      await writeFile(join(pubCtx.workspaceDir, "sub", "notes.txt"), "prefixed share bytes");

      const created = await pubApp.inject({
        method: "POST",
        url: "/stored/api/shares",
        payload: { path: "sub/notes.txt" },
        headers: { cookie: pubCookie },
      });
      expect(created.statusCode).toBe(201);
      const shareUrl = created.json().share.url as string;
      expect(shareUrl.startsWith("https://files.example/stored/s/")).toBe(true);
      const token = tokenFrom(created);
      const slug = shareUrl.split("/").pop() as string;

      const listed = await pubApp.inject({
        method: "GET",
        url: "/stored/api/files?path=sub",
        headers: { cookie: pubCookie },
      });
      expect(listed.statusCode).toBe(200);
      const entries = listed.json().entries as Array<{
        name: string;
        share: { url: string } | null;
      }>;
      expect(entries.find((entry) => entry.name === "notes.txt")?.share?.url).toBe(shareUrl);

      const raw = await pubApp.inject({
        method: "GET",
        url: `/stored/s/${token}/${slug}`,
      });
      expect(raw.statusCode).toBe(200);
      expect(raw.body).toBe("prefixed share bytes");
      assertRawHeaders(raw);

      const unprefixed = await pubApp.inject({
        method: "GET",
        url: `/s/${token}/${slug}`,
        headers: { accept: "text/html" },
      });
      assertPlain404(unprefixed);
    } finally {
      await disposeContext(pubCtx);
    }
  });
});

describe("ShareService path sync helpers (slice D preparation)", () => {
  it("rewrites exact and descendant shares, replaces collisions and removes subtrees", () => {
    const dataDir = join(ctx.root, "sync-data");
    const db = new StoredDb(dataDir);
    try {
      const shares = new ShareService(db, loadConfig({ STORED_DATA_DIR: dataDir }));
      shares.ensureShare("a.txt");
      shares.ensureShare("folder/b.txt");
      shares.ensureShare("folder_1/c.txt");
      shares.ensureShare("folder_1x/d.txt");
      shares.ensureShare("target.txt");
      shares.ensureShare("target/b.txt");
      expect(shares.tokensByPath().size).toBe(6);

      shares.rewriteSharePaths("folder", "renamed");
      const after = shares.tokensByPath();
      expect(after.has("folder/b.txt")).toBe(false);
      expect(after.has("renamed/b.txt")).toBe(true);
      expect(after.has("folder_1/c.txt")).toBe(true);
      expect(after.has("folder_1x/d.txt")).toBe(true);

      shares.rewriteSharePaths("a.txt", "target.txt");
      expect(shares.findByPath("a.txt")).toBeNull();
      expect(shares.findByPath("target.txt")).not.toBeNull();
      expect(shares.findByPath("target/b.txt")).not.toBeNull();

      shares.removeSharesUnder("folder_1");
      expect(shares.findByPath("folder_1/c.txt")).toBeNull();
      expect(shares.findByPath("folder_1x/d.txt")).not.toBeNull();
      expect(shares.findByPath("a.txt")).toBeNull();
      expect(shares.findByPath("target.txt")).not.toBeNull();

      shares.removeSharesUnder("target");
      expect(shares.findByPath("target.txt")).not.toBeNull();
      expect(shares.findByPath("target/b.txt")).toBeNull();
    } finally {
      db.close();
    }
  });
});

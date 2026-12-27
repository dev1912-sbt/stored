import { afterEach, beforeEach, describe, expect, it } from "vitest";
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
const NEW_PASSWORD = "base-path-new-password-2";
const PREFIX = "/stored";
const CONFIG_SCRIPT =
  '<script id="stored-config" type="application/json">{"basePath":"/stored","publicUrl":"https://example.com/stored"}</script>';

let ctx: TestContext;

beforeEach(async () => {
  ctx = await createContext({
    STORED_ADMIN_PASSWORD: STARTING,
    STORED_PUBLIC_URL: "https://example.com/stored/",
  });
});

afterEach(async () => {
  await disposeContext(ctx);
});

function assertPlain404(
  res: { statusCode: number; headers: Record<string, unknown>; body: string },
  label: string,
): void {
  expect(res.statusCode, label).toBe(404);
  expect(res.headers["content-type"], label).toBe("text/plain; charset=utf-8");
  expect(res.body, label).toBe("Not found");
  expect(res.body, label).not.toContain("stored-test-marker");
}

describe("base path injection and routing", () => {
  it("injects <base> and #stored-config in the right order", async () => {
    const app = await startApp(ctx);
    const res = await app.inject({
      method: "GET",
      url: "/stored/files/a%20b",
      headers: { accept: "text/html" },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-cache");
    expect(res.headers["content-type"]).toContain("text/html");
    expect(res.body).toContain('<head>\n    <base href="/stored/">');
    expect(res.body.indexOf('<base href="/stored/">')).toBeLessThan(
      res.body.indexOf("<title>stored-test-marker</title>"),
    );
    expect(res.body).toContain(CONFIG_SCRIPT);
    expect(res.body.indexOf(CONFIG_SCRIPT)).toBeLessThan(
      res.body.indexOf('<script type="module" src="./assets/app.js"></script>'),
    );
  });

  it("injects root config when STORED_PUBLIC_URL is unset", async () => {
    const rootCtx = await createContext({ STORED_ADMIN_PASSWORD: STARTING });
    try {
      const app = await startApp(rootCtx);
      const res = await app.inject({
        method: "GET",
        url: "/files/a",
        headers: { accept: "text/html" },
      });
      expect(res.statusCode).toBe(200);
      expect(res.body).toContain('<base href="/">');
      expect(res.body).toContain(
        '<script id="stored-config" type="application/json">{"basePath":"","publicUrl":null}</script>',
      );
    } finally {
      await disposeContext(rootCtx);
    }
  });

  it("serves the shell at /stored, /stored/, /stored?x=1 and supports HEAD", async () => {
    const app = await startApp(ctx);
    for (const url of ["/stored", "/stored/", "/stored?x=1", "/stored/files/deep/a.txt"]) {
      const res = await app.inject({ method: "GET", url, headers: { accept: "text/html" } });
      expect(res.statusCode, url).toBe(200);
      expect(res.body, url).toContain("stored-test-marker");
      expect(res.headers["cache-control"], url).toBe("no-cache");
    }
    const head = await app.inject({
      method: "HEAD",
      url: "/stored/files/x",
      headers: { accept: "text/html" },
    });
    expect(head.statusCode).toBe(200);
    expect(head.body).toBe("");
    expect(head.headers["cache-control"]).toBe("no-cache");
  });

  it("serves immutable assets and refuses missing assets under the prefix", async () => {
    const app = await startApp(ctx);
    const ok = await app.inject({ method: "GET", url: "/stored/assets/app.js" });
    expect(ok.statusCode).toBe(200);
    expect(ok.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    expect(ok.body).toContain("stored-asset");

    const missing = await app.inject({
      method: "GET",
      url: "/stored/assets/missing.js",
      headers: { accept: "text/html" },
    });
    assertPlain404(missing, "missing asset");
  });

  it("keeps API, raw, SPA and healthz behavior under the prefix", async () => {
    const app = await startApp(ctx);
    const unauth = await app.inject({ method: "GET", url: "/stored/api/auth/me" });
    expect(unauth.statusCode).toBe(401);
    expect(unauth.json()).toEqual({
      error: { code: "unauthorized", message: "Authentication required." },
    });

    const auth = await login(app, STARTING, {}, PREFIX);
    expect(auth.statusCode).toBe(200);
    const cookie = setCookieValue(auth.headers);
    const changed = await app.inject({
      method: "POST",
      url: "/stored/api/auth/change-password",
      payload: { newPassword: NEW_PASSWORD },
      headers: { cookie },
    });
    expect(changed.statusCode).toBe(204);
    const session = setCookieValue(changed.headers);

    const unknownApi = await app.inject({
      method: "GET",
      url: "/stored/api/nope",
      headers: { cookie: session },
    });
    expect(unknownApi.statusCode).toBe(404);
    expect(unknownApi.json().error.code).toBe("not_found");

    const unknownShare = await app.inject({
      method: "GET",
      url: "/stored/s/abc",
      headers: { accept: "text/html" },
    });
    assertPlain404(unknownShare, "unknown share");

    const healthz = await app.inject({ method: "GET", url: "/healthz" });
    expect(healthz.statusCode).toBe(200);
    expect(healthz.json()).toEqual({ ok: true });

    const healthzAlias = await app.inject({ method: "GET", url: "/stored/healthz" });
    expect(healthzAlias.statusCode).toBe(200);
    expect(healthzAlias.json()).toEqual({ ok: true });
  });

  it("returns plain 404 for every path outside the base prefix", async () => {
    const app = await startApp(ctx);
    for (const url of [
      "/",
      "/files",
      "/api/auth/me",
      "/assets/app.js",
      "/s/abc",
      "/storedfoo",
      "/storedx/files",
    ]) {
      const res = await app.inject({ method: "GET", url, headers: { accept: "text/html" } });
      assertPlain404(res, url);
    }
  });

  it("handles prefixed uploads and SSE", async () => {
    const app = await startApp(ctx);
    const cookie = await fullSessionCookie(app, STARTING, NEW_PASSWORD, PREFIX);
    const boundary = "stored-base-path-boundary";
    const payload = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="hello.txt"\r\nContent-Type: text/plain\r\n\r\nhello bytes\r\n--${boundary}--\r\n`;
    const upload = await app.inject({
      method: "POST",
      url: "/stored/api/uploads?path=",
      headers: { cookie, "content-type": `multipart/form-data; boundary=${boundary}` },
      payload,
    });
    expect(upload.statusCode).toBe(201);
    expect(upload.json().entry.name).toBe("hello.txt");

    await app.listen({ port: 0, host: "127.0.0.1" });
    const address = app.server.address();
    if (address === null || typeof address === "string") throw new Error("No listener address.");
    const base = `http://127.0.0.1:${address.port}`;
    const controller = new AbortController();
    const sse = await fetch(`${base}/stored/api/events`, {
      headers: { cookie },
      signal: controller.signal,
    });
    expect(sse.status).toBe(200);
    expect(sse.headers.get("content-type")).toContain("text/event-stream");
    const reader = sse.body?.getReader();
    expect(reader).toBeDefined();
    const first = await reader?.read();
    expect(new TextDecoder().decode(first?.value)).toContain("event: hello");
    controller.abort();
    await reader?.cancel().catch(() => {});

    const outsideSse = await fetch(`${base}/api/events`, { headers: { cookie } });
    expect(outsideSse.status).toBe(404);
    expect(outsideSse.headers.get("content-type")).toBe("text/plain; charset=utf-8");
  });
});

describe("origin-only STORED_PUBLIC_URL regression", () => {
  it("keeps basePath empty and root behavior", async () => {
    const rootCtx = await createContext({
      STORED_ADMIN_PASSWORD: STARTING,
      STORED_PUBLIC_URL: "https://example.com",
    });
    try {
      expect(rootCtx.config.basePath).toBe("");
      expect(rootCtx.config.publicUrl).toBe("https://example.com");
      const app = await startApp(rootCtx);
      const shell = await app.inject({
        method: "GET",
        url: "/files/x",
        headers: { accept: "text/html" },
      });
      expect(shell.statusCode).toBe(200);
      expect(shell.body).toContain('<base href="/">');
      expect(shell.body).toContain(
        '<script id="stored-config" type="application/json">{"basePath":"","publicUrl":"https://example.com"}</script>',
      );
      expect((await app.inject({ method: "GET", url: "/healthz" })).statusCode).toBe(200);
      expect((await app.inject({ method: "GET", url: "/api/auth/me" })).statusCode).toBe(401);
      expect((await app.inject({ method: "GET", url: "/assets/app.js" })).statusCode).toBe(200);
    } finally {
      await disposeContext(rootCtx);
    }
  });
});

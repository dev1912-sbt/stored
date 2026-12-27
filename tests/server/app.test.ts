import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { StoredDb } from "../../src/server/db.js";
import {
  createContext,
  disposeContext,
  login,
  setCookieValue,
  startApp,
  type TestContext,
} from "./helpers.js";

const MARKER = "<title>stored-test-marker</title>";

let ctx: TestContext;

beforeEach(async () => {
  ctx = await createContext({ STORED_ADMIN_PASSWORD: "starting-password-1" });
});

afterEach(async () => {
  await disposeContext(ctx);
});

describe("buildApp", () => {
  it("serves /healthz", async () => {
    const app = await startApp(ctx);
    const res = await app.inject({ method: "GET", url: "/healthz" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("keeps the unauthenticated /api/auth/me 401 shape", async () => {
    const app = await startApp(ctx);
    const res = await app.inject({ method: "GET", url: "/api/auth/me" });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({
      error: { code: "unauthorized", message: "Authentication required." },
    });
  });

  it("returns 404 JSON for unknown /api routes when authenticated, 401 otherwise", async () => {
    const app = await startApp(ctx);
    const denied = await app.inject({ method: "GET", url: "/api/nope" });
    expect(denied.statusCode).toBe(401);
    expect(denied.json().error.code).toBe("unauthorized");

    const auth = await login(app, "starting-password-1");
    const cookie = setCookieValue(auth.headers);
    const forced = await app.inject({ method: "GET", url: "/api/nope", headers: { cookie } });
    expect(forced.statusCode).toBe(403);
    expect(forced.json().error.code).toBe("password_change_required");

    const changed = await app.inject({
      method: "POST",
      url: "/api/auth/change-password",
      payload: { newPassword: "app-test-new-password" },
      headers: { cookie },
    });
    expect(changed.statusCode).toBe(204);
    const newCookie = setCookieValue(changed.headers);
    const res = await app.inject({
      method: "GET",
      url: "/api/nope",
      headers: { cookie: newCookie },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe("not_found");
  });

  it("never serves the shell or JSON for /s/*", async () => {
    const app = await startApp(ctx);
    const res = await app.inject({
      method: "GET",
      url: "/s/abc/def",
      headers: { accept: "text/html" },
    });
    expect(res.statusCode).toBe(404);
    expect(res.body).not.toContain(MARKER);
    expect(res.headers["content-type"]).toContain("text/plain");
  });

  it("serves index.html with no-cache for app paths", async () => {
    const app = await startApp(ctx);
    for (const url of ["/", "/files/Photos/a%20b.jpg", "/settings", "/login"]) {
      const res = await app.inject({ method: "GET", url, headers: { accept: "text/html" } });
      expect(res.statusCode, url).toBe(200);
      expect(res.body, url).toContain(MARKER);
      expect(res.headers["cache-control"]).toBe("no-cache");
      expect(res.headers["content-type"]).toContain("text/html");
    }
  });

  it("serves immutable built assets and 404s missing ones", async () => {
    const app = await startApp(ctx);
    const ok = await app.inject({ method: "GET", url: "/assets/app.js" });
    expect(ok.statusCode).toBe(200);
    expect(ok.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    expect(ok.headers["content-type"]).toContain("javascript");

    const missing = await app.inject({ method: "GET", url: "/assets/missing.js" });
    expect(missing.statusCode).toBe(404);
    expect(missing.body).not.toContain(MARKER);
    expect(missing.headers["content-type"]).toContain("text/plain");
  });

  it("supports HEAD on SPA paths with an empty body", async () => {
    const app = await startApp(ctx);
    const res = await app.inject({
      method: "HEAD",
      url: "/files/x",
      headers: { accept: "text/html" },
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe("");
  });

  it("returns plain 404 for html-accepting app paths without Accept: text/html", async () => {
    const app = await startApp(ctx);
    const res = await app.inject({ method: "GET", url: "/files/x" });
    expect(res.statusCode).toBe(404);
    expect(res.body).not.toContain(MARKER);
    expect(res.headers["content-type"]).toContain("text/plain");
  });

  it("builds and stays healthy with a missing clientDir", async () => {
    const app = await startApp(ctx, { clientDir: `${ctx.root}/does-not-exist` });
    expect((await app.inject({ method: "GET", url: "/healthz" })).statusCode).toBe(200);
    const res = await app.inject({ method: "GET", url: "/", headers: { accept: "text/html" } });
    expect(res.statusCode).toBe(404);
    expect(res.headers["content-type"]).toContain("text/plain");
  });

  it("closes the SQLite database on app close", async () => {
    const app = await startApp(ctx);
    await app.close();
    const db = new StoredDb(ctx.dataDir);
    expect(db.getSetting("password_hash")).toBeNull();
    db.close();
  });
});

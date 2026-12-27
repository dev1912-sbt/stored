import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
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

const STARTING = "starting-password-1";
const NEW_PASSWORD = "brand-new-password-2";
const DB_PASSWORD = "db-stored-password-3";

function probeRoute(app: FastifyInstance): void {
  app.get("/api/__probe", async () => ({ probe: true }));
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function withDb<T>(dataDir: string, fn: (db: StoredDb) => T): T {
  const db = new StoredDb(dataDir);
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

let ctx: TestContext;

beforeEach(async () => {
  ctx = await createContext({ STORED_ADMIN_PASSWORD: STARTING });
});

afterEach(async () => {
  await disposeContext(ctx);
});

describe("auth bootstrap", () => {
  it("temp-password mode logs the password once and accepts it on login", async () => {
    const tempCtx = await createContext();
    try {
      const app = await startApp(tempCtx);
      const matches = [
        ...tempCtx.logs.join("\n").matchAll(/Temporary admin password: ([A-Za-z0-9]{20})/g),
      ];
      expect(matches).toHaveLength(1);
      const temp = matches[0]?.[1];
      expect(temp).toBeDefined();
      if (!temp) throw new Error("missing temp password");
      const res = await login(app, temp);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ mustChangePassword: true });
    } finally {
      await disposeContext(tempCtx);
    }
  });

  it("starting-password mode logs no temp password and accepts STORED_ADMIN_PASSWORD", async () => {
    const app = await startApp(ctx);
    expect(ctx.logs.join("\n")).not.toContain("Temporary admin password");
    const res = await login(app, STARTING);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ mustChangePassword: true });
  });

  it("DB mode ignores STORED_ADMIN_PASSWORD and uses only the stored hash", async () => {
    const first = await startApp(ctx);
    const loginRes = await login(first, STARTING);
    const cookie = setCookieValue(loginRes.headers);
    const changed = await first.inject({
      method: "POST",
      url: "/api/auth/change-password",
      payload: { newPassword: DB_PASSWORD },
      headers: { cookie },
    });
    expect(changed.statusCode).toBe(204);
    await first.close();

    ctx.apps = [];
    ctx.logs = [];
    const second = await startApp(ctx);
    expect(ctx.logs.join("\n")).not.toContain("Temporary admin password");
    expect((await login(second, STARTING)).statusCode).toBe(401);
    const dbRes = await login(second, DB_PASSWORD);
    expect(dbRes.statusCode).toBe(200);
    expect(dbRes.json()).toEqual({ mustChangePassword: false });
  });
});

describe("sessions and cookies", () => {
  it("stores only the SHA-256 of the cookie id and sets HttpOnly/SameSite=Lax/Path=/", async () => {
    const app = await startApp(ctx);
    const res = await login(app, STARTING);
    const setCookie = String(res.headers["set-cookie"]);
    const cookie = setCookieValue(res.headers);
    const id = cookie.split("=", 2)[1] ?? "";
    expect(id).toHaveLength(43);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Path=/");
    expect(setCookie).not.toContain("Domain=");
    expect(setCookie).not.toContain("Secure");
    withDb(ctx.dataDir, (db) => {
      const rows = db.db.prepare("SELECT id_hash FROM sessions").all() as { id_hash: string }[];
      expect(rows).toHaveLength(1);
      expect(rows[0]?.id_hash).toBe(sha256Hex(id));
      expect(rows[0]?.id_hash).not.toBe(id);
    });
  });

  it("uses __Host-stored_session and Secure with trustProxy + X-Forwarded-Proto: https", async () => {
    const app = await startApp(ctx, { trustProxy: ["127.0.0.1"] });
    const res = await login(app, STARTING, { "x-forwarded-proto": "https" });
    const setCookie = String(res.headers["set-cookie"]);
    expect(setCookie).toContain("__Host-stored_session=");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).not.toContain("Domain=");
  });

  it("rejects sessions idle for more than 14 days and prunes them", async () => {
    const app = await startApp(ctx);
    const cookie = setCookieValue((await login(app, STARTING)).headers);
    withDb(ctx.dataDir, (db) => {
      db.db
        .prepare("UPDATE sessions SET last_seen_at = ?")
        .run(Date.now() - 15 * 24 * 60 * 60 * 1000);
    });
    const res = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie } });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe("unauthorized");
    withDb(ctx.dataDir, (db) => {
      expect((db.db.prepare("SELECT COUNT(*) AS n FROM sessions").get() as { n: number }).n).toBe(
        0,
      );
    });
  });

  it("rejects sessions past their 30-day absolute expiry", async () => {
    const app = await startApp(ctx);
    const cookie = setCookieValue((await login(app, STARTING)).headers);
    withDb(ctx.dataDir, (db) => {
      db.db.prepare("UPDATE sessions SET expires_at = ?").run(Date.now() - 1000);
    });
    expect(
      (await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie } })).statusCode,
    ).toBe(401);
  });

  it("logout deletes the session row, clears the cookie and invalidates it", async () => {
    const app = await startApp(ctx);
    const cookie = setCookieValue((await login(app, STARTING)).headers);
    const out = await app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: { cookie },
    });
    expect(out.statusCode).toBe(204);
    expect(String(out.headers["set-cookie"])).toContain("stored_session=;");
    expect(
      (await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie } })).statusCode,
    ).toBe(401);
    withDb(ctx.dataDir, (db) => {
      expect((db.db.prepare("SELECT COUNT(*) AS n FROM sessions").get() as { n: number }).n).toBe(
        0,
      );
    });
  });
});

describe("forced change gate", () => {
  it("blocks every other /api route globally and allows me/change-password/logout", async () => {
    const app = await startApp(ctx, {}, probeRoute);
    expect((await app.inject({ method: "GET", url: "/api/__probe" })).statusCode).toBe(401);

    const cookie = setCookieValue((await login(app, STARTING)).headers);
    const me = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toEqual({ mustChangePassword: true });

    const blocked = await app.inject({ method: "GET", url: "/api/__probe", headers: { cookie } });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json()).toEqual({
      error: {
        code: "password_change_required",
        message: "You must set a new password before continuing.",
      },
    });

    const changed = await app.inject({
      method: "POST",
      url: "/api/auth/change-password",
      payload: { newPassword: NEW_PASSWORD },
      headers: { cookie },
    });
    expect(changed.statusCode).toBe(204);
    expect(
      (await app.inject({ method: "GET", url: "/api/__probe", headers: { cookie } })).statusCode,
    ).toBe(401);
    const newCookie = setCookieValue(changed.headers);
    expect(
      (
        await app.inject({ method: "GET", url: "/api/__probe", headers: { cookie: newCookie } })
      ).json(),
    ).toEqual({
      probe: true,
    });
  });
});

describe("change-password", () => {
  it("enforces length and difference from bootstrap credential during forced change", async () => {
    const app = await startApp(ctx, {}, probeRoute);
    const cookie = setCookieValue((await login(app, STARTING)).headers);

    const short = await app.inject({
      method: "POST",
      url: "/api/auth/change-password",
      payload: { newPassword: "too-short" },
      headers: { cookie },
    });
    expect(short.statusCode).toBe(400);
    expect(short.json().error.code).toBe("bad_request");

    const same = await app.inject({
      method: "POST",
      url: "/api/auth/change-password",
      payload: { newPassword: STARTING },
      headers: { cookie },
    });
    expect(same.statusCode).toBe(400);
    expect(same.json().error.message).toBe(
      "New password must be different from the first-run password.",
    );

    const ok = await app.inject({
      method: "POST",
      url: "/api/auth/change-password",
      payload: { newPassword: NEW_PASSWORD },
      headers: { cookie },
    });
    expect(ok.statusCode).toBe(204);
    const newCookie = setCookieValue(ok.headers);
    expect(newCookie).not.toBe(cookie);
    expect(
      (await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie } })).statusCode,
    ).toBe(401);
    const me = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { cookie: newCookie },
    });
    expect(me.json()).toEqual({ mustChangePassword: false });
    expect(
      (await app.inject({ method: "GET", url: "/api/__probe", headers: { cookie: newCookie } }))
        .statusCode,
    ).toBe(200);
  });

  it("from settings verifies currentPassword, rejects reuse, rotates session and deletes others", async () => {
    const app = await startApp(ctx);
    const firstCookie = setCookieValue((await login(app, STARTING)).headers);
    await app.inject({
      method: "POST",
      url: "/api/auth/change-password",
      payload: { newPassword: DB_PASSWORD },
      headers: { cookie: firstCookie },
    });
    const cookie1 = setCookieValue((await login(app, DB_PASSWORD)).headers);
    const cookie2 = setCookieValue((await login(app, DB_PASSWORD)).headers);

    const missing = await app.inject({
      method: "POST",
      url: "/api/auth/change-password",
      payload: { newPassword: NEW_PASSWORD },
      headers: { cookie: cookie1 },
    });
    expect(missing.statusCode).toBe(400);
    expect(missing.json().error.message).toBe("Current password is incorrect.");

    const wrong = await app.inject({
      method: "POST",
      url: "/api/auth/change-password",
      payload: { currentPassword: STARTING, newPassword: NEW_PASSWORD },
      headers: { cookie: cookie1 },
    });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().error.message).toBe("Current password is incorrect.");

    const reuse = await app.inject({
      method: "POST",
      url: "/api/auth/change-password",
      payload: { currentPassword: DB_PASSWORD, newPassword: DB_PASSWORD },
      headers: { cookie: cookie1 },
    });
    expect(reuse.statusCode).toBe(400);
    expect(reuse.json().error.message).toBe("New password must be different from the current one.");

    const ok = await app.inject({
      method: "POST",
      url: "/api/auth/change-password",
      payload: { currentPassword: DB_PASSWORD, newPassword: NEW_PASSWORD },
      headers: { cookie: cookie1 },
    });
    expect(ok.statusCode).toBe(204);
    const rotated = setCookieValue(ok.headers);
    expect(
      (await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie: cookie1 } }))
        .statusCode,
    ).toBe(401);
    expect(
      (await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie: cookie2 } }))
        .statusCode,
    ).toBe(401);
    expect(
      (await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie: rotated } }))
        .statusCode,
    ).toBe(200);
    expect((await login(app, DB_PASSWORD)).statusCode).toBe(401);
    expect((await login(app, NEW_PASSWORD)).statusCode).toBe(200);
  });
});

describe("login throttling", () => {
  it("locks the account after 5 failures, refuses even the right password, and escalates backoff", async () => {
    const app = await startApp(ctx);
    for (let i = 0; i < 5; i += 1) {
      const res = await login(app, "wrong-password-x");
      expect(res.statusCode, `attempt ${i + 1}`).toBe(401);
      expect(res.json()).toEqual({
        error: { code: "unauthorized", message: "Incorrect password." },
      });
    }
    const locked = await login(app, STARTING);
    expect(locked.statusCode).toBe(429);
    expect(locked.json().error.code).toBe("rate_limited");
    expect(Number(locked.headers["retry-after"])).toBeGreaterThan(0);

    withDb(ctx.dataDir, (db) => {
      db.deleteSetting("login_locked_until");
    });
    expect((await login(app, STARTING)).statusCode).toBe(200);
    withDb(ctx.dataDir, (db) => {
      expect(db.getSetting("login_failures")).toBeNull();
      expect(db.getSetting("login_locked_until")).toBeNull();
    });

    for (let i = 0; i < 5; i += 1)
      expect((await login(app, "wrong-password-x")).statusCode).toBe(401);
    withDb(ctx.dataDir, (db) => {
      db.deleteSetting("login_locked_until");
    });
    const escalated = await login(app, "wrong-password-x");
    expect(escalated.statusCode).toBe(429);
    expect(escalated.headers["retry-after"]).toBe("60");
  });

  it("applies the 30-attempt per-IP limiter independently of the account lock", async () => {
    const app = await startApp(ctx, { trustProxy: ["127.0.0.1"] });
    for (let i = 0; i < 30; i += 1) {
      const res = await login(app, "wrong-password-x");
      expect(res.statusCode, `attempt ${i + 1}`).toBe(401);
      withDb(ctx.dataDir, (db) => {
        db.deleteSetting("login_failures");
        db.deleteSetting("login_locked_until");
      });
    }
    const blocked = await login(app, STARTING);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error.code).toBe("rate_limited");
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);

    const otherIp = await login(app, STARTING, { "x-forwarded-for": "203.0.113.10" });
    expect(otherIp.statusCode).toBe(200);
  });
});

describe("CSRF / same-origin", () => {
  it("enforces Origin or Sec-Fetch-Site on mutating /api routes including login", async () => {
    const app = await startApp(ctx);
    const evil = await login(app, STARTING, { origin: "https://evil.example" });
    expect(evil.statusCode).toBe(403);
    expect(evil.json()).toEqual({
      error: { code: "forbidden", message: "Cross-origin request refused." },
    });

    const crossSite = await login(app, STARTING, { "sec-fetch-site": "cross-site" });
    expect(crossSite.statusCode).toBe(403);

    const okOrigin = await login(app, STARTING, {
      host: "files.example.com",
      origin: "https://files.example.com",
    });
    expect(okOrigin.statusCode).toBe(200);
    const cookie = setCookieValue(okOrigin.headers);

    const badChange = await app.inject({
      method: "POST",
      url: "/api/auth/change-password",
      payload: { newPassword: NEW_PASSWORD },
      headers: { cookie, origin: "https://evil.example" },
    });
    expect(badChange.statusCode).toBe(403);
    expect(badChange.json().error.code).toBe("forbidden");

    const okChange = await app.inject({
      method: "POST",
      url: "/api/auth/change-password",
      payload: { newPassword: NEW_PASSWORD },
      headers: { cookie, "sec-fetch-site": "same-origin" },
    });
    expect(okChange.statusCode).toBe(204);
  });
});

describe("auth under a public path prefix", () => {
  it("sets __Host Secure Path=/ cookie and passes same-origin CSRF under the prefix", async () => {
    const pubCtx = await createContext({
      STORED_ADMIN_PASSWORD: STARTING,
      STORED_PUBLIC_URL: "https://files.example/stored",
    });
    try {
      const app = await startApp(pubCtx);
      const authorized = {
        host: "files.example",
        origin: "https://files.example",
      };
      const res = await login(app, STARTING, authorized, "/stored");
      expect(res.statusCode).toBe(200);
      const setCookie = String(res.headers["set-cookie"]);
      expect(setCookie).toContain("__Host-stored_session=");
      expect(setCookie).toContain("Secure");
      expect(setCookie).toContain("HttpOnly");
      expect(setCookie).toContain("SameSite=Lax");
      expect(setCookie).toContain("Path=/");
      expect(setCookie).not.toContain("Domain=");
      const cookie = setCookieValue(res.headers);

      const crossOrigin = await app.inject({
        method: "POST",
        url: "/stored/api/auth/change-password",
        payload: { newPassword: NEW_PASSWORD },
        headers: { cookie, ...authorized, origin: "https://evil.example" },
      });
      expect(crossOrigin.statusCode).toBe(403);
      expect(crossOrigin.json().error.code).toBe("forbidden");

      const changed = await app.inject({
        method: "POST",
        url: "/stored/api/auth/change-password",
        payload: { newPassword: NEW_PASSWORD },
        headers: { cookie, ...authorized },
      });
      expect(changed.statusCode).toBe(204);
      const session = setCookieValue(changed.headers);
      expect(String(changed.headers["set-cookie"])).toContain("__Host-stored_session=");

      const me = await app.inject({
        method: "GET",
        url: "/stored/api/auth/me",
        headers: { cookie: session, ...authorized },
      });
      expect(me.statusCode).toBe(200);
      expect(me.json()).toEqual({ mustChangePassword: false });

      const outside = await app.inject({
        method: "GET",
        url: "/api/auth/me",
        headers: { cookie: session, ...authorized },
      });
      expect(outside.statusCode).toBe(404);
    } finally {
      await disposeContext(pubCtx);
    }
  });
});

describe("logging hygiene", () => {
  it("never logs passwords, cookies or session ids on failed or successful logins", async () => {
    const app = await startApp(ctx);
    const failedPassword = "wrong-secret-password-99";
    expect((await login(app, failedPassword)).statusCode).toBe(401);
    const success = await login(app, STARTING);
    const cookie = setCookieValue(success.headers);
    const sessionId = cookie.split("=", 2)[1] ?? "";
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/auth/change-password",
          payload: { newPassword: NEW_PASSWORD },
          headers: { cookie },
        })
      ).statusCode,
    ).toBe(204);
    const logText = ctx.logs.join("\n");
    for (const secret of [failedPassword, STARTING, NEW_PASSWORD, cookie, sessionId]) {
      expect(logText, secret).not.toContain(secret);
    }
  });
});

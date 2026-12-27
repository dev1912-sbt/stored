import { createHash, randomBytes, randomInt } from "node:crypto";
import type { FastifyBaseLogger, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { ERROR_CODES } from "../../shared/routes.js";
import type { ServerConfig } from "../config.js";
import type { StoredDb } from "../db.js";
import { errorBody } from "../errors.js";
import { hashPassword, verifyPassword } from "./password.js";

const ABSOLUTE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const IDLE_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const IDLE_UPDATE_MS = 60 * 1000;
const IP_WINDOW_MS = 15 * 60 * 1000;
const IP_MAX_ATTEMPTS = 30;
const IP_PRUNE_INTERVAL_MS = 5 * 60 * 1000;
const ACCOUNT_LOCK_AFTER = 5;
const ACCOUNT_LOCK_BASE_MS = 30 * 1000;
const ACCOUNT_LOCK_MAX_MS = 15 * 60 * 1000;
const SESSION_ID_BYTES = 32;
const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const FORCED_CHANGE_ALLOWED = new Set([
  "GET /api/auth/me",
  "POST /api/auth/change-password",
  "POST /api/auth/logout",
]);

export interface AuthSession {
  sessionHash: string;
  mustChangePassword: boolean;
}

export interface LoginBody {
  password: string;
}

export interface ChangePasswordBody {
  currentPassword?: string;
  newPassword: string;
}

interface SessionRow {
  id_hash: string;
  created_at: number;
  last_seen_at: number;
  expires_at: number;
  must_change_password: number;
}

declare module "fastify" {
  interface FastifyRequest {
    authSession?: AuthSession;
  }
}

function pathnameOf(url: string): string {
  return url.split("?", 1)[0] ?? "";
}

function isApiPath(url: string): boolean {
  const pathname = pathnameOf(url);
  return pathname === "/api" || pathname.startsWith("/api/");
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function generateTempPassword(): string {
  let password = "";
  for (let i = 0; i < 20; i += 1) {
    password += BASE62.charAt(randomInt(BASE62.length));
  }
  return password;
}

function retryMessage(seconds: number): string {
  return `Too many attempts. Try again in ${seconds} seconds.`;
}

export function isSecureRequest(request: FastifyRequest, config: ServerConfig): boolean {
  return config.publicUrl?.startsWith("https://") === true || request.protocol === "https";
}

export function sessionCookieName(secure: boolean): string {
  return secure ? "__Host-stored_session" : "stored_session";
}

function cookieOptions(secure: boolean, maxAge: number) {
  return { httpOnly: true, sameSite: "lax" as const, path: "/", secure, maxAge };
}

export class AuthService {
  private bootstrapHash: string | null = null;
  private readonly ipAttempts = new Map<string, number[]>();
  private readonly pruneTimer: NodeJS.Timeout;

  constructor(
    private readonly db: StoredDb,
    private readonly config: ServerConfig,
  ) {
    this.pruneTimer = setInterval(() => this.pruneIpAttempts(Date.now()), IP_PRUNE_INTERVAL_MS);
    this.pruneTimer.unref();
  }

  bootstrap(log: FastifyBaseLogger): void {
    if (this.db.getSetting("password_hash") !== null) {
      this.bootstrapHash = null;
      return;
    }
    if (this.config.adminPassword !== null) {
      this.bootstrapHash = hashPassword(this.config.adminPassword);
      return;
    }
    const tempPassword = generateTempPassword();
    this.bootstrapHash = hashPassword(tempPassword);
    log.warn(
      `No admin password hash and STORED_ADMIN_PASSWORD is empty. Temporary admin password: ${tempPassword} (you will be asked to change it at first sign-in).`,
    );
  }

  dispose(): void {
    clearInterval(this.pruneTimer);
  }

  private checkSameOrigin(request: FastifyRequest): boolean {
    const origin = request.headers.origin;
    if (typeof origin === "string" && origin !== "") {
      let originHost: string;
      try {
        originHost = new URL(origin).host.toLowerCase();
      } catch {
        return false;
      }
      const host = request.headers.host?.toLowerCase();
      return host !== undefined && originHost === host;
    }
    const fetchSite = request.headers["sec-fetch-site"];
    if (typeof fetchSite === "string" && fetchSite !== "") {
      return fetchSite.toLowerCase() === "same-origin";
    }
    return true;
  }

  private authenticate(request: FastifyRequest): AuthSession | null {
    const rawId = request.cookies[sessionCookieName(isSecureRequest(request, this.config))];
    if (typeof rawId !== "string" || rawId.length === 0) return null;
    const sessionHash = sha256Hex(rawId);
    const now = Date.now();
    this.db.db
      .prepare("DELETE FROM sessions WHERE expires_at <= ? OR last_seen_at < ?")
      .run(now, now - IDLE_TTL_MS);
    const row = this.db.db.prepare("SELECT * FROM sessions WHERE id_hash = ?").get(sessionHash) as
      | SessionRow
      | undefined;
    if (!row) return null;
    if (now - row.last_seen_at > IDLE_UPDATE_MS) {
      this.db.db
        .prepare("UPDATE sessions SET last_seen_at = ? WHERE id_hash = ?")
        .run(now, sessionHash);
    }
    return { sessionHash, mustChangePassword: row.must_change_password === 1 };
  }

  installGuard(app: FastifyInstance): void {
    app.addHook("onRequest", async (request, reply) => {
      if (!isApiPath(request.url)) return;

      if (MUTATING_METHODS.has(request.method) && !this.checkSameOrigin(request)) {
        return reply
          .code(403)
          .send(errorBody(ERROR_CODES.forbidden, "Cross-origin request refused."));
      }

      if (request.method === "POST" && pathnameOf(request.url) === "/api/auth/login") {
        return;
      }

      const session = this.authenticate(request);
      if (!session) {
        return reply
          .code(401)
          .send(errorBody(ERROR_CODES.unauthorized, "Authentication required."));
      }
      request.authSession = session;

      if (
        session.mustChangePassword &&
        !FORCED_CHANGE_ALLOWED.has(`${request.method} ${pathnameOf(request.url)}`)
      ) {
        return reply
          .code(403)
          .send(
            errorBody(
              ERROR_CODES.passwordChangeRequired,
              "You must set a new password before continuing.",
            ),
          );
      }
    });
  }

  private createSession(
    request: FastifyRequest,
    reply: FastifyReply,
    mustChangePassword: boolean,
  ): void {
    const id = randomBytes(SESSION_ID_BYTES).toString("base64url");
    const sessionHash = sha256Hex(id);
    const now = Date.now();
    const expiresAt = now + ABSOLUTE_TTL_MS;
    this.db.db
      .prepare(
        "INSERT INTO sessions (id_hash, created_at, last_seen_at, expires_at, must_change_password) VALUES (?, ?, ?, ?, ?)",
      )
      .run(sessionHash, now, now, expiresAt, mustChangePassword ? 1 : 0);
    const secure = isSecureRequest(request, this.config);
    reply.setCookie(
      sessionCookieName(secure),
      id,
      cookieOptions(secure, Math.floor(ABSOLUTE_TTL_MS / 1000)),
    );
  }

  private pruneIpAttempts(now: number): void {
    const cutoff = now - IP_WINDOW_MS;
    for (const [ip, times] of this.ipAttempts) {
      const kept = times.filter((time) => time > cutoff);
      if (kept.length === 0) this.ipAttempts.delete(ip);
      else this.ipAttempts.set(ip, kept);
    }
  }

  private consumeIpAttempt(ip: string, now: number): boolean {
    this.pruneIpAttempts(now);
    const times = this.ipAttempts.get(ip) ?? [];
    if (times.length >= IP_MAX_ATTEMPTS) return false;
    times.push(now);
    this.ipAttempts.set(ip, times);
    return true;
  }

  private ipRetryAfter(ip: string, now: number): number {
    const times = this.ipAttempts.get(ip) ?? [];
    const oldest = times[0] ?? now;
    return Math.max(1, Math.ceil((oldest + IP_WINDOW_MS - now) / 1000));
  }

  login(request: FastifyRequest<{ Body: LoginBody }>, reply: FastifyReply): FastifyReply {
    const now = Date.now();
    const ip = request.ip;
    if (!this.consumeIpAttempt(ip, now)) {
      const seconds = this.ipRetryAfter(ip, now);
      reply.header("Retry-After", String(seconds));
      return reply.code(429).send(errorBody(ERROR_CODES.rateLimited, retryMessage(seconds)));
    }

    const lockedUntilRaw = this.db.getSetting("login_locked_until");
    const lockedUntil = lockedUntilRaw === null ? Number.NaN : Number(lockedUntilRaw);
    if (Number.isFinite(lockedUntil) && lockedUntil > now) {
      const seconds = Math.max(1, Math.ceil((lockedUntil - now) / 1000));
      reply.header("Retry-After", String(seconds));
      return reply.code(429).send(errorBody(ERROR_CODES.rateLimited, retryMessage(seconds)));
    }
    if (lockedUntilRaw !== null) this.db.deleteSetting("login_locked_until");

    const dbHash = this.db.getSetting("password_hash");
    const expectedHash = dbHash ?? this.bootstrapHash;
    const mustChangePassword = dbHash === null;
    if (expectedHash === null || !verifyPassword(request.body.password, expectedHash)) {
      const failures = (Number(this.db.getSetting("login_failures") ?? "0") || 0) + 1;
      this.db.setSetting("login_failures", String(failures));
      if (failures >= ACCOUNT_LOCK_AFTER) {
        const delay = Math.min(
          ACCOUNT_LOCK_BASE_MS * 2 ** (failures - ACCOUNT_LOCK_AFTER),
          ACCOUNT_LOCK_MAX_MS,
        );
        this.db.setSetting("login_locked_until", String(now + delay));
        if (failures > ACCOUNT_LOCK_AFTER) {
          const seconds = Math.max(1, Math.ceil(delay / 1000));
          reply.header("Retry-After", String(seconds));
          return reply.code(429).send(errorBody(ERROR_CODES.rateLimited, retryMessage(seconds)));
        }
      }
      return reply.code(401).send(errorBody(ERROR_CODES.unauthorized, "Incorrect password."));
    }

    this.db.deleteSetting("login_failures");
    this.db.deleteSetting("login_locked_until");
    this.ipAttempts.delete(ip);
    this.createSession(request, reply, mustChangePassword);
    return reply.code(200).send({ mustChangePassword });
  }

  logout(request: FastifyRequest, reply: FastifyReply): FastifyReply {
    const session = request.authSession;
    if (session) {
      this.db.db.prepare("DELETE FROM sessions WHERE id_hash = ?").run(session.sessionHash);
    }
    const secure = isSecureRequest(request, this.config);
    reply.clearCookie(sessionCookieName(secure), {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure,
    });
    return reply.code(204).send();
  }

  changePassword(
    request: FastifyRequest<{ Body: ChangePasswordBody }>,
    reply: FastifyReply,
  ): FastifyReply {
    const session = request.authSession;
    if (!session) {
      return reply.code(401).send(errorBody(ERROR_CODES.unauthorized, "Authentication required."));
    }
    const { currentPassword, newPassword } = request.body;
    const dbHash = this.db.getSetting("password_hash");
    if (session.mustChangePassword) {
      if (this.bootstrapHash !== null && verifyPassword(newPassword, this.bootstrapHash)) {
        return reply
          .code(400)
          .send(
            errorBody(
              ERROR_CODES.badRequest,
              "New password must be different from the first-run password.",
            ),
          );
      }
    } else {
      if (
        typeof currentPassword !== "string" ||
        currentPassword === "" ||
        dbHash === null ||
        !verifyPassword(currentPassword, dbHash)
      ) {
        return reply
          .code(400)
          .send(errorBody(ERROR_CODES.badRequest, "Current password is incorrect."));
      }
      if (verifyPassword(newPassword, dbHash)) {
        return reply
          .code(400)
          .send(
            errorBody(
              ERROR_CODES.badRequest,
              "New password must be different from the current one.",
            ),
          );
      }
    }

    this.db.setSetting("password_hash", hashPassword(newPassword));
    this.db.deleteSetting("login_failures");
    this.db.deleteSetting("login_locked_until");
    this.bootstrapHash = null;
    this.db.db.prepare("DELETE FROM sessions").run();
    this.createSession(request, reply, false);
    return reply.code(204).send();
  }

  me(request: FastifyRequest, reply: FastifyReply): FastifyReply {
    const session = request.authSession;
    if (!session) {
      return reply.code(401).send(errorBody(ERROR_CODES.unauthorized, "Authentication required."));
    }
    return reply.code(200).send({ mustChangePassword: session.mustChangePassword });
  }
}

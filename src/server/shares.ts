import { createHash, randomBytes } from "node:crypto";
import { extensionOf } from "../shared/media.js";
import type { ServerConfig } from "./config.js";
import type { StoredDb } from "./db.js";

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const TOKEN_LENGTH = 22;
const TOKEN_BYTES = 16;
const MAX_SLUG_LENGTH = 48;
const TOKEN_SHAPE = /^[0-9A-Za-z]{22}$/;

export interface ShareRow {
  path: string;
  token: string;
  created_at: number;
}

/** 128 CSPRNG bits mapped 1:1 onto 22 base62 characters (2^128 < 62^22). */
export function mintToken(): string {
  const bits = BigInt(`0x${randomBytes(TOKEN_BYTES).toString("hex")}`);
  const radix = BigInt(BASE62.length);
  let value = bits;
  let out = "";
  for (let i = 0; i < TOKEN_LENGTH; i += 1) {
    out = BASE62.charAt(Number(value % radix)) + out;
    value /= radix;
  }
  return out;
}

export function isValidToken(token: string): boolean {
  return TOKEN_SHAPE.test(token);
}

/** Lowercased extension, kept only when 1–10 ASCII alphanumerics. */
export function extForName(name: string): string {
  const ext = extensionOf(name);
  return /^[a-z0-9]{1,10}$/.test(ext) ? ext : "";
}

/** Sanitized stem of the file name, diacritics stripped, max 48 chars, never empty. */
export function slugForName(name: string): string {
  const ext = extensionOf(name);
  const stem = ext === "" ? name : name.slice(0, name.length - ext.length - 1);
  const slug = stem
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/g, "");
  return slug === "" ? "file" : slug;
}

export function sixHex(token: string): string {
  return createHash("sha256").update(token).digest("hex").slice(0, 6);
}

export function shareUrl(base: string, token: string, name: string): string {
  const ext = extForName(name);
  const suffix = ext === "" ? "" : `.${ext}`;
  return `${base}/s/${token}/${slugForName(name)}-${sixHex(token)}${suffix}`;
}

export function requestOrigin(request: { protocol: string; host: string }): string {
  return `${request.protocol}://${request.host}`;
}

export class ShareService {
  constructor(
    private readonly db: StoredDb,
    private readonly config: ServerConfig,
  ) {}

  baseUrl(origin: string): string {
    return this.config.publicUrl ?? origin;
  }

  findByPath(path: string): string | null {
    const row = this.db.db.prepare("SELECT token FROM shares WHERE path = ?").get(path) as
      | { token: string }
      | undefined;
    return row?.token ?? null;
  }

  findByToken(token: string): { path: string } | null {
    const row = this.db.db.prepare("SELECT path FROM shares WHERE token = ?").get(token) as
      | { path: string }
      | undefined;
    return row ?? null;
  }

  tokensByPath(): Map<string, string> {
    const rows = this.db.db.prepare("SELECT path, token FROM shares").all() as Array<{
      path: string;
      token: string;
    }>;
    return new Map(rows.map((row) => [row.path, row.token]));
  }

  ensureShare(path: string): { token: string; created: boolean } {
    const existing = this.findByPath(path);
    if (existing !== null) return { token: existing, created: false };
    const insert = this.db.db.prepare(
      "INSERT OR IGNORE INTO shares (path, token, created_at) VALUES (?, ?, ?)",
    );
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const token = mintToken();
      const result = insert.run(path, token, Date.now());
      if (result.changes > 0) return { token, created: true };
      const current = this.findByPath(path);
      if (current !== null) return { token: current, created: false };
    }
    throw new Error("Could not allocate a unique share token.");
  }

  removeShare(path: string): void {
    this.db.db.prepare("DELETE FROM shares WHERE path = ?").run(path);
  }

  /** Prefix-exact rewrite of a path and its descendants; target rows are replaced. */
  rewriteSharePaths(oldPath: string, newPath: string): void {
    if (oldPath === newPath) return;
    const prefix = `${oldPath}/`;
    const run = this.db.db.transaction(() => {
      const rows = this.db.db
        .prepare(
          "SELECT path, token, created_at FROM shares WHERE path = ? OR substr(path, 1, ?) = ?",
        )
        .all(oldPath, prefix.length, prefix) as ShareRow[];
      if (rows.length === 0) return;
      const del = this.db.db.prepare("DELETE FROM shares WHERE path = ?");
      const ins = this.db.db.prepare(
        "INSERT INTO shares (path, token, created_at) VALUES (?, ?, ?)",
      );
      const targets = rows.map((row) => newPath + row.path.slice(oldPath.length));
      for (const row of rows) del.run(row.path);
      for (const target of targets) del.run(target);
      for (let i = 0; i < rows.length; i += 1) {
        const row = rows[i];
        const target = targets[i];
        if (row !== undefined && target !== undefined) {
          ins.run(target, row.token, row.created_at);
        }
      }
    });
    run();
  }

  /** Remove the share at path and all shares beneath it (substr avoids LIKE wildcards). */
  removeSharesUnder(path: string): void {
    if (path === "") {
      this.db.db.prepare("DELETE FROM shares").run();
      return;
    }
    this.db.db
      .prepare("DELETE FROM shares WHERE path = ? OR substr(path, 1, ?) = ?")
      .run(path, path.length + 1, `${path}/`);
  }
}

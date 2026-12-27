import { describe, expect, it } from "vitest";
import { StoredDb } from "../../src/server/db.js";
import { createContext, disposeContext } from "./helpers.js";

describe("StoredDb", () => {
  it("creates dataDir, exact schema, WAL mode, user_version and typed setting helpers", async () => {
    const ctx = await createContext();
    try {
      const db = new StoredDb(ctx.dataDir);
      try {
        expect(db.db.pragma("journal_mode", { simple: true })).toBe("wal");
        expect(db.db.pragma("user_version", { simple: true })).toBe(1);
        const tables = db.db
          .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
          .all() as { name: string }[];
        expect(tables.map((row) => row.name)).toEqual(["jobs", "sessions", "settings", "shares"]);

        const columns = (name: string) =>
          (db.db.prepare(`PRAGMA table_info(${name})`).all() as { name: string }[]).map(
            (row) => row.name,
          );
        expect(columns("settings")).toEqual(["key", "value"]);
        expect(columns("sessions")).toEqual([
          "id_hash",
          "created_at",
          "last_seen_at",
          "expires_at",
          "must_change_password",
        ]);
        expect(columns("shares")).toEqual(["path", "token", "created_at"]);
        expect(columns("jobs")).toEqual([
          "id",
          "type",
          "path",
          "destination",
          "state",
          "bytes_total",
          "bytes_done",
          "error",
          "created_at",
          "started_at",
          "finished_at",
        ]);
        expect(columns("sessions")[4]).toBe("must_change_password");

        expect(db.getSetting("password_hash")).toBeNull();
        db.setSetting("password_hash", "$argon2id$example");
        expect(db.getSetting("password_hash")).toBe("$argon2id$example");
        db.setSetting("password_hash", "updated");
        expect(db.getSetting("password_hash")).toBe("updated");
        db.deleteSetting("password_hash");
        expect(db.getSetting("password_hash")).toBeNull();
      } finally {
        db.close();
      }
    } finally {
      await disposeContext(ctx);
    }
  });

  it("reports a clear error when dataDir is a file", async () => {
    const ctx = await createContext();
    try {
      const { writeFile } = await import("node:fs/promises");
      const blocked = `${ctx.root}/not-a-dir`;
      await writeFile(blocked, "x");
      expect(() => new StoredDb(blocked)).toThrow(
        /Cannot (create STORED_DATA_DIR|open SQLite database)/,
      );
    } finally {
      await disposeContext(ctx);
    }
  });
});

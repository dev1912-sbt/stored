import { chmodSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id_hash TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  must_change_password INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS shares (
  path TEXT PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  path TEXT NOT NULL,
  destination TEXT,
  state TEXT NOT NULL,
  bytes_total INTEGER NOT NULL DEFAULT 0,
  bytes_done INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  created_at INTEGER NOT NULL,
  started_at INTEGER,
  finished_at INTEGER
);
`;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class StoredDb {
  private readonly connection: Database.Database;

  constructor(dataDir: string) {
    try {
      mkdirSync(dataDir, { recursive: true });
    } catch (error) {
      throw new Error(`Cannot create STORED_DATA_DIR "${dataDir}": ${errorMessage(error)}`, {
        cause: error,
      });
    }
    const dbPath = join(dataDir, "stored.db");
    try {
      this.connection = new Database(dbPath);
    } catch (error) {
      throw new Error(`Cannot open SQLite database "${dbPath}": ${errorMessage(error)}`, {
        cause: error,
      });
    }
    try {
      this.connection.pragma("journal_mode = WAL");
      this.connection.pragma("busy_timeout = 5000");
      this.connection.exec(SCHEMA);
      this.connection.pragma("user_version = 1");
      try {
        chmodSync(dbPath, 0o600);
      } catch {
        // Best effort: Windows and some filesystems ignore POSIX mode bits.
      }
    } catch (error) {
      this.connection.close();
      throw new Error(`Cannot initialize SQLite database "${dbPath}": ${errorMessage(error)}`, {
        cause: error,
      });
    }
  }

  get db(): Database.Database {
    return this.connection;
  }

  getSetting(key: string): string | null {
    const row = this.connection.prepare("SELECT value FROM settings WHERE key = ?").get(key) as
      | { value: string }
      | undefined;
    return row?.value ?? null;
  }

  setSetting(key: string, value: string): void {
    this.connection
      .prepare(
        "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      )
      .run(key, value);
  }

  deleteSetting(key: string): void {
    this.connection.prepare("DELETE FROM settings WHERE key = ?").run(key);
  }

  close(): void {
    this.connection.close();
  }
}

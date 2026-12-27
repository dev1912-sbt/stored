import { randomBytes } from "node:crypto";
import type { Stats } from "node:fs";
import { type FileHandle, mkdir, open, rm } from "node:fs/promises";
import { join } from "node:path";
import {
  JOBS_PAGE_LIMIT,
  JOBS_RETENTION_MS,
  type Job,
  type JobState,
  type JobType,
} from "../shared/jobs.js";
import type { StoredDb } from "./db.js";
import type { EventHub } from "./events.js";
import {
  kindOfStat,
  type Mutations,
  type RenameImpl,
  resolveEntryAbs,
  stageSymlink,
  type WalkItem,
  walkTree,
} from "./mutations.js";
import { type Workspace, WorkspaceError } from "./workspace.js";

const CHUNK_SIZE = 1024 * 1024;
const PROGRESS_INTERVAL_MS = 250;
const PROGRESS_ZERO_DELTA = 1024 * 1024;

interface JobRow {
  id: string;
  type: JobType;
  path: string;
  destination: string | null;
  state: JobState;
  bytes_total: number;
  bytes_done: number;
  error: string | null;
  created_at: number;
  started_at: number | null;
  finished_at: number | null;
}

interface ProgressState {
  total: number;
  done: number;
  lastPersistAt: number;
  lastPersistDone: number;
}

export interface JobServiceDeps {
  db: StoredDb;
  workspace: Workspace;
  mutations: Mutations;
  events: EventHub;
  renameImpl?: RenameImpl;
}

class JobFailure extends Error {}

function toJob(row: JobRow): Job {
  return {
    id: row.id,
    type: row.type,
    path: row.path,
    destination: row.destination,
    state: row.state,
    bytesTotal: row.bytes_total,
    bytesDone: row.bytes_done,
    error: row.error,
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

function fsCode(error: unknown): string | undefined {
  return error instanceof Error && "code" in error && typeof error.code === "string"
    ? error.code
    : undefined;
}

function isMissing(error: unknown): boolean {
  if (error instanceof WorkspaceError) return error.statusCode === 404;
  const code = fsCode(error);
  return code === "ENOENT" || code === "ENOTDIR";
}

function plainReason(error: unknown): string {
  if (error instanceof WorkspaceError) return error.message;
  if (error instanceof JobFailure) return error.message;
  switch (fsCode(error)) {
    case "ENOENT":
    case "ENOTDIR":
      return "A file or folder is no longer there.";
    case "EACCES":
    case "EPERM":
      return "Permission denied.";
    case "ENOSPC":
      return "Not enough disk space.";
    case "ENAMETOOLONG":
      return "That name is too long.";
    case "EEXIST":
    case "ENOTEMPTY":
      return "A file or folder with that name already exists.";
    default:
      return "An unexpected error occurred.";
  }
}

function isInside(parent: readonly string[], candidate: readonly string[]): boolean {
  return (
    candidate.length >= parent.length &&
    parent.every((segment, index) => candidate[index] === segment)
  );
}

export class JobService {
  private readonly db: StoredDb;
  private readonly workspace: Workspace;
  private readonly mutations: Mutations;
  private readonly events: EventHub;
  private readonly renameImpl?: RenameImpl;
  private disposed = false;
  private loop: Promise<void> | null = null;
  private progress: ProgressState = {
    total: 0,
    done: 0,
    lastPersistAt: 0,
    lastPersistDone: 0,
  };

  constructor(deps: JobServiceDeps) {
    this.db = deps.db;
    this.workspace = deps.workspace;
    this.mutations = deps.mutations;
    this.events = deps.events;
    this.renameImpl = deps.renameImpl;
  }

  private tmpDir(): string {
    return join(this.workspace.root, ".stored", "tmp");
  }

  private getJobRow(id: string): JobRow {
    const row = this.db.db.prepare("SELECT * FROM jobs WHERE id = ?").get(id) as JobRow | undefined;
    if (row === undefined) throw new Error("Job row disappeared.");
    return row;
  }

  private getJob(id: string): Job {
    return toJob(this.getJobRow(id));
  }

  private nextQueued(): JobRow | undefined {
    return this.db.db
      .prepare(
        "SELECT * FROM jobs WHERE state = 'queued' ORDER BY created_at ASC, rowid ASC LIMIT 1",
      )
      .get() as JobRow | undefined;
  }

  /** Boot recovery: unfinished rows become interrupted and staging is emptied. */
  async recover(): Promise<void> {
    this.db.db
      .prepare(
        "UPDATE jobs SET state = 'interrupted', finished_at = ? WHERE state IN ('queued', 'running')",
      )
      .run(Date.now());
    const tmp = this.tmpDir();
    await rm(tmp, { recursive: true, force: true });
    await mkdir(tmp, { recursive: true });
    this.prune();
  }

  enqueue(type: JobType, srcRel: string, destRel: string | null): Job {
    const id = randomBytes(16).toString("hex");
    const now = Date.now();
    this.db.db
      .prepare(
        "INSERT INTO jobs (id, type, path, destination, state, bytes_total, bytes_done, error, created_at, started_at, finished_at) VALUES (?, ?, ?, ?, 'queued', 0, 0, NULL, ?, NULL, NULL)",
      )
      .run(id, type, srcRel, destRel, now);
    const job = this.getJob(id);
    this.events.broadcast("job", job);
    this.kick();
    return job;
  }

  list(): Job[] {
    const cutoff = Date.now() - JOBS_RETENTION_MS;
    const active = this.db.db
      .prepare(
        "SELECT * FROM jobs WHERE state IN ('queued', 'running') ORDER BY created_at DESC, rowid DESC",
      )
      .all() as JobRow[];
    const terminal = this.db.db
      .prepare(
        "SELECT * FROM jobs WHERE state IN ('done', 'failed', 'interrupted') AND finished_at >= ? ORDER BY created_at DESC, rowid DESC LIMIT ?",
      )
      .all(cutoff, JOBS_PAGE_LIMIT) as JobRow[];
    return [...active, ...terminal].map(toJob);
  }

  prune(): void {
    const cutoff = Date.now() - JOBS_RETENTION_MS;
    this.db.db
      .prepare(
        `DELETE FROM jobs
         WHERE state IN ('done', 'failed', 'interrupted')
           AND (finished_at IS NULL OR finished_at < ?
             OR rowid NOT IN (
               SELECT rowid FROM jobs
               WHERE state IN ('done', 'failed', 'interrupted')
               ORDER BY created_at DESC, rowid DESC LIMIT ?
             ))`,
      )
      .run(cutoff, JOBS_PAGE_LIMIT);
  }

  dispose(): Promise<void> {
    this.disposed = true;
    return this.loop ?? Promise.resolve();
  }

  private kick(): void {
    if (this.disposed || this.loop !== null) return;
    const loop = this.pump().finally(() => {
      if (this.loop === loop) this.loop = null;
    });
    this.loop = loop;
  }

  private async pump(): Promise<void> {
    while (!this.disposed) {
      const row = this.nextQueued();
      if (row === undefined) break;
      try {
        await this.runJob(row);
      } catch {
        // Unexpected internal failure: leave the row for boot recovery and keep the loop alive.
      }
    }
  }

  private setProgress(id: string, done: number, total: number, force = false): void {
    this.progress.done = done;
    this.progress.total = total;
    const now = Date.now();
    const delta = done - this.progress.lastPersistDone;
    const minDelta = total === 0 ? PROGRESS_ZERO_DELTA : Math.max(1, Math.ceil(total / 100));
    if (!force && (now - this.progress.lastPersistAt < PROGRESS_INTERVAL_MS || delta < minDelta)) {
      return;
    }
    this.db.db
      .prepare("UPDATE jobs SET bytes_total = ?, bytes_done = ? WHERE id = ?")
      .run(total, done, id);
    this.progress.lastPersistAt = now;
    this.progress.lastPersistDone = done;
    this.events.broadcast("job", this.getJob(id));
  }

  private async runJob(row: JobRow): Promise<void> {
    this.db.db
      .prepare("UPDATE jobs SET state = 'running', started_at = ? WHERE id = ?")
      .run(Date.now(), row.id);
    this.events.broadcast("job", this.getJob(row.id));
    this.progress = { total: 0, done: 0, lastPersistAt: Date.now(), lastPersistDone: 0 };

    let error: string | null = null;
    try {
      if (row.type === "copy") await this.copyJob(row);
      else if (row.type === "move") await this.moveJob(row);
      else await this.deleteJob(row);
    } catch (failure) {
      error = failure instanceof JobFailure ? failure.message : plainReason(failure);
    }

    this.db.db
      .prepare(
        "UPDATE jobs SET state = ?, error = ?, finished_at = ?, bytes_total = ?, bytes_done = ? WHERE id = ?",
      )
      .run(
        error === null ? "done" : "failed",
        error,
        Date.now(),
        this.progress.total,
        this.progress.done,
        row.id,
      );
    this.events.broadcast("job", this.getJob(row.id));
    for (const path of this.affectedDirs(row)) this.events.broadcast("files-changed", { path });
    this.prune();
  }

  private affectedDirs(row: JobRow): string[] {
    const srcParent = row.path.includes("/") ? row.path.slice(0, row.path.lastIndexOf("/")) : "";
    const dest = row.destination ?? "";
    if (row.type === "copy") return [dest];
    if (row.type === "delete") return [srcParent];
    return srcParent === dest ? [srcParent] : [srcParent, dest];
  }

  private async copyFile(
    id: string,
    srcAbs: string,
    dstAbs: string,
    doneBefore: number,
    total: number,
  ): Promise<number> {
    let src: FileHandle | undefined;
    let dst: FileHandle | undefined;
    let done = doneBefore;
    const chunk = Buffer.allocUnsafe(CHUNK_SIZE);
    try {
      src = await open(srcAbs, "r");
      dst = await open(dstAbs, "wx");
      for (;;) {
        const { bytesRead } = await src.read(chunk, 0, chunk.length, null);
        if (bytesRead === 0) break;
        let written = 0;
        while (written < bytesRead) {
          const result = await dst.write(chunk, written, bytesRead - written);
          written += result.bytesWritten;
        }
        done += bytesRead;
        this.setProgress(id, done, total);
      }
      await dst.sync();
    } finally {
      await dst?.close().catch(() => {});
      await src?.close().catch(() => {});
    }
    return done;
  }

  /** Build the entire staged tree in .stored/tmp outside the mutation queue. */
  private async stageTree(id: string, source: { abs: string; stat: Stats }): Promise<string> {
    const tmp = this.tmpDir();
    await mkdir(tmp, { recursive: true });
    const stageAbs = join(tmp, `${id}-stage`);
    await rm(stageAbs, { recursive: true, force: true });
    const items = await walkTree(source.abs, "");
    let total = 0;
    for (const item of items) {
      if (item.stat.isFile()) total += item.stat.size;
    }
    this.setProgress(id, 0, total, true);

    let done = 0;
    try {
      if (source.stat.isDirectory()) {
        await mkdir(stageAbs);
        for (const item of items.slice(1)) {
          const out = join(stageAbs, item.rel);
          if (item.stat.isDirectory()) await mkdir(out);
          else if (item.stat.isFile()) {
            done = await this.copyFile(id, item.abs, out, done, total);
          } else if (item.stat.isSymbolicLink()) {
            await stageSymlink(item.abs, out);
          } else {
            throw new WorkspaceError(400, "Unsupported entry type.", "bad_request");
          }
        }
      } else if (source.stat.isFile()) {
        done = await this.copyFile(id, source.abs, stageAbs, done, total);
      } else if (source.stat.isSymbolicLink()) {
        await stageSymlink(source.abs, stageAbs);
      } else {
        throw new WorkspaceError(400, "Unsupported entry type.", "bad_request");
      }
    } catch (error) {
      await rm(stageAbs, { recursive: true, force: true }).catch(() => {});
      throw error;
    }
    return stageAbs;
  }

  private async copyJob(row: JobRow): Promise<void> {
    if (row.destination === null) throw new JobFailure("Couldn't copy: no destination.");
    let source: Awaited<ReturnType<typeof resolveEntryAbs>>;
    let destSegments: string[];
    try {
      source = await resolveEntryAbs(this.workspace, row.path.split("/"));
      destSegments = this.workspace.parseSegments(row.destination, { allowRoot: true });
      await this.workspace.resolveDir(destSegments);
    } catch (error) {
      throw new JobFailure(`Couldn't copy "${row.path}": ${plainReason(error)}`);
    }
    try {
      const stageAbs = await this.stageTree(row.id, source);
      try {
        await this.mutations.commitStagedItem(stageAbs, destSegments, source.name);
      } finally {
        await rm(stageAbs, { recursive: true, force: true }).catch(() => {});
      }
    } catch (error) {
      throw new JobFailure(`Couldn't copy "${source.name}": ${plainReason(error)}`);
    }
  }

  private async deleteTree(
    id: string,
    source: Awaited<ReturnType<typeof resolveEntryAbs>>,
  ): Promise<void> {
    let items: WalkItem[];
    try {
      items = (await walkTree(source.abs, "")).reverse();
    } catch (error) {
      if (isMissing(error)) return;
      throw error;
    }
    let total = 0;
    for (const item of items) {
      if (item.stat.isFile()) total += item.stat.size;
    }
    this.setProgress(id, 0, total, true);
    let done = 0;
    const errors: string[] = [];
    for (const item of items) {
      const rel = item.rel === "" ? source.rel : `${source.rel}/${item.rel}`;
      const kind = kindOfStat(item.stat);
      try {
        await this.mutations.removeOne(rel, kind);
        if (kind === "file") done += item.stat.size;
        this.setProgress(id, done, total);
      } catch {
        errors.push(rel.slice(rel.lastIndexOf("/") + 1));
      }
    }
    if (errors.length > 0) {
      const names = errors.slice(0, 3).join(", ");
      throw new JobFailure(
        `${errors.length} of ${items.length} items could not be deleted: ${names}`,
      );
    }
  }

  private async deleteJob(row: JobRow): Promise<void> {
    let source: Awaited<ReturnType<typeof resolveEntryAbs>>;
    try {
      source = await resolveEntryAbs(this.workspace, row.path.split("/"));
    } catch (error) {
      if (isMissing(error)) return;
      throw error;
    }
    await this.deleteTree(row.id, source);
  }

  private async moveJob(row: JobRow): Promise<void> {
    if (row.destination === null) throw new JobFailure("Couldn't move: no destination.");
    let source: Awaited<ReturnType<typeof resolveEntryAbs>>;
    let destSegments: string[];
    try {
      source = await resolveEntryAbs(this.workspace, row.path.split("/"));
      destSegments = this.workspace.parseSegments(row.destination, { allowRoot: true });
      const srcSegments = row.path.split("/");
      if (source.stat.isDirectory() && isInside(srcSegments, destSegments)) {
        throw new WorkspaceError(400, "You can't move a folder into itself.", "bad_request");
      }
      await this.workspace.resolveDir(destSegments);
    } catch (error) {
      throw new JobFailure(`Couldn't move "${row.path}": ${plainReason(error)}`);
    }

    try {
      await this.mutations.moveSameFs(row.path.split("/"), destSegments, this.renameImpl);
      return;
    } catch (error) {
      if (fsCode(error) !== "EXDEV") {
        throw new JobFailure(`Couldn't move "${source.name}": ${plainReason(error)}`);
      }
    }

    try {
      const stageAbs = await this.stageTree(row.id, source);
      let finalRel: string;
      try {
        finalRel = await this.mutations.commitStagedItem(stageAbs, destSegments, source.name);
      } finally {
        await rm(stageAbs, { recursive: true, force: true }).catch(() => {});
      }
      await this.mutations.rewriteSharePaths(source.rel, finalRel);
      await this.deleteTree(row.id, source);
    } catch (error) {
      throw new JobFailure(`Couldn't move "${source.name}": ${plainReason(error)}`);
    }
  }
}

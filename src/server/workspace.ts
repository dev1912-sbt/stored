import { constants, type Dirent, mkdirSync, type Stats } from "node:fs";
import { type FileHandle, lstat, open, readdir } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import type { FileEntry, FileKind, FileListing } from "../shared/files.js";

export type WorkspaceErrorStatus = 400 | 403 | 404 | 409;

export class WorkspaceError extends Error {
  constructor(
    readonly statusCode: WorkspaceErrorStatus,
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = "WorkspaceError";
  }
}

export interface OpenedFile {
  handle: FileHandle;
  absPath: string;
  name: string;
  size: number;
  mtimeMs: number;
}

function badRequest(): WorkspaceError {
  return new WorkspaceError(400, "Bad request.", "bad_request");
}

function notFound(): WorkspaceError {
  return new WorkspaceError(404, "Not found.", "not_found");
}

function isFsError(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

function throwPathError(error: unknown): never {
  if (
    isFsError(error, "ENOENT") ||
    isFsError(error, "ENOTDIR") ||
    isFsError(error, "ELOOP") ||
    isFsError(error, "EISDIR")
  ) {
    throw notFound();
  }
  if (isFsError(error, "EACCES") || isFsError(error, "EPERM")) {
    throw new WorkspaceError(403, "Forbidden.", "forbidden");
  }
  throw error;
}

type KindSource = Pick<Dirent, "isDirectory" | "isFile" | "isSymbolicLink">;

function kindOf(entry: KindSource): FileKind {
  if (entry.isDirectory()) return "dir";
  if (entry.isFile()) return "file";
  if (entry.isSymbolicLink()) return "symlink";
  return "other";
}

export class Workspace {
  readonly root: string;
  private readonly rootPrefix: string;

  constructor(rootDir: string) {
    this.root = resolve(rootDir);
    this.rootPrefix = this.root.endsWith(sep) ? this.root : `${this.root}${sep}`;
    try {
      mkdirSync(this.root, { recursive: true });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`Cannot create workspace root "${this.root}": ${reason}`);
    }
  }

  parseSegments(input: string | undefined, opts: { allowRoot: boolean }): string[] {
    if (input === undefined || input === "") {
      if (opts.allowRoot) return [];
      throw badRequest();
    }
    if (input.startsWith("/") || input.endsWith("/")) throw badRequest();
    const segments = input.split("/");
    for (const segment of segments) {
      if (segment === "" || segment === "." || segment === ".." || segment.includes("\\")) {
        throw badRequest();
      }
      for (let i = 0; i < segment.length; i += 1) {
        const code = segment.charCodeAt(i);
        if (code < 0x20 || code === 0x7f) throw badRequest();
      }
    }
    if (segments[0] === ".stored") throw notFound();
    return segments;
  }

  private confined(abs: string): string {
    if (abs !== this.root && !abs.startsWith(this.rootPrefix)) throw notFound();
    return abs;
  }

  /** Walk every prefix with lstat; symlinks and non-directory parents are never traversed. */
  private async walk(
    segments: readonly string[],
  ): Promise<{ abs: string; stat: Stats | undefined }> {
    if (segments[0] === ".stored") throw notFound();
    let current = this.root;
    let stat: Stats | undefined;
    for (let i = 0; i < segments.length; i += 1) {
      current = this.confined(resolve(current, segments[i] ?? ""));
      try {
        stat = await lstat(current);
      } catch (error) {
        throwPathError(error);
      }
      if (stat.isSymbolicLink()) throw notFound();
      if (i < segments.length - 1 && !stat.isDirectory()) throw notFound();
    }
    return { abs: current, stat };
  }

  async statKind(segments: readonly string[]): Promise<FileKind> {
    if (segments.length === 0) throw notFound();
    const { stat } = await this.walk(segments);
    if (stat === undefined) throw notFound();
    return kindOf(stat);
  }

  async resolveDir(segments: readonly string[]): Promise<string> {
    if (segments.length === 0) return this.root;
    const { abs, stat } = await this.walk(segments);
    if (!stat?.isDirectory()) throw notFound();
    return abs;
  }

  async resolveFile(segments: readonly string[]): Promise<string> {
    if (segments.length === 0) throw notFound();
    const { abs, stat } = await this.walk(segments);
    if (!stat?.isFile()) throw notFound();
    return abs;
  }

  async openFile(segments: readonly string[]): Promise<OpenedFile> {
    const absPath = await this.resolveFile(segments);
    const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0);
    let handle: FileHandle;
    try {
      handle = await open(absPath, flags);
    } catch (error) {
      throwPathError(error);
    }
    let stat: Stats;
    try {
      stat = await handle.stat();
    } catch (error) {
      await handle.close().catch(() => {});
      throwPathError(error);
    }
    if (!stat.isFile()) {
      await handle.close().catch(() => {});
      throw notFound();
    }
    return {
      handle,
      absPath,
      name: segments[segments.length - 1] ?? "",
      size: stat.size,
      mtimeMs: stat.mtimeMs,
    };
  }

  async list(segments: readonly string[]): Promise<FileListing> {
    const dir = await this.resolveDir(segments);
    let dirents: Dirent[];
    try {
      dirents = await readdir(dir, { withFileTypes: true });
    } catch (error) {
      throwPathError(error);
    }
    const entries: FileEntry[] = [];
    for (const dirent of dirents) {
      if (segments.length === 0 && dirent.name === ".stored") continue;
      const kind = kindOf(dirent);
      let stat: Stats;
      try {
        stat = await lstat(join(dir, dirent.name));
      } catch {
        continue;
      }
      entries.push({
        name: dirent.name,
        path: [...segments, dirent.name].join("/"),
        kind,
        size: kind === "file" ? stat.size : null,
        modifiedAt: Math.trunc(stat.mtimeMs),
        share: null,
      });
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, "en"));
    return {
      path: segments.join("/"),
      parent: segments.length === 0 ? null : segments.slice(0, -1).join("/"),
      entries,
    };
  }
}

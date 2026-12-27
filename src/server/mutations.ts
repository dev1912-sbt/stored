import type { Dirent, Stats } from "node:fs";
import {
  link,
  lstat,
  mkdir,
  readdir,
  readlink,
  rename,
  rmdir,
  symlink,
  unlink,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import type { FileEntry, FileKind } from "../shared/files.js";
import type { ShareService } from "./shares.js";
import { type Workspace, WorkspaceError } from "./workspace.js";

export type RenameImpl = (from: string, to: string) => Promise<void>;

const MAX_CONFLICT_SUFFIX = 10_000;

function fsCode(error: unknown): string | undefined {
  return error instanceof Error && "code" in error && typeof error.code === "string"
    ? error.code
    : undefined;
}

export function mapFsError(error: unknown): never {
  if (error instanceof WorkspaceError) throw error;
  const code = fsCode(error);
  if (code === "ENOENT" || code === "ENOTDIR" || code === "ELOOP" || code === "EISDIR") {
    throw new WorkspaceError(404, "Not found.", "not_found");
  }
  if (code === "EACCES" || code === "EPERM") {
    throw new WorkspaceError(403, "Forbidden.", "forbidden");
  }
  if (code === "EEXIST" || code === "ENOTEMPTY") {
    throw new WorkspaceError(409, "A file or folder with that name already exists.", "conflict");
  }
  if (code === "ENAMETOOLONG") {
    throw new WorkspaceError(400, "That name is too long.", "bad_request");
  }
  throw error;
}

function conflict(): WorkspaceError {
  return new WorkspaceError(409, "A file or folder with that name already exists.", "conflict");
}

function badName(message: string): WorkspaceError {
  return new WorkspaceError(400, message, "bad_request");
}

export function validateEntryName(name: unknown, opts: { atRoot: boolean }): string {
  if (typeof name !== "string" || name === "") throw badName("Enter a name.");
  if (name === "." || name === "..") throw badName("That name isn't allowed.");
  if (name.includes("/") || name.includes("\\")) {
    throw badName("Names can't contain / or \\");
  }
  for (let i = 0; i < name.length; i += 1) {
    const code = name.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) throw badName("That name isn't allowed.");
  }
  if (Buffer.byteLength(name, "utf8") > 255) throw badName("That name is too long.");
  if (opts.atRoot && name === ".stored") throw badName("That name is reserved.");
  return name;
}

/** Desired name first, then `name (1).ext`, `name (2).ext`, … (dirs keep dots). */
export function* conflictCandidates(desiredName: string, isDir: boolean): Generator<string> {
  yield desiredName;
  const dot = isDir ? -1 : desiredName.lastIndexOf(".");
  const hasExt = dot > 0 && dot < desiredName.length - 1;
  const stem = hasExt ? desiredName.slice(0, dot) : desiredName;
  const ext = hasExt ? desiredName.slice(dot) : "";
  for (let n = 1; n <= MAX_CONFLICT_SUFFIX; n += 1) {
    yield `${stem} (${n})${ext}`;
  }
}

async function probeExisting(abs: string): Promise<boolean> {
  try {
    await lstat(abs);
    return true;
  } catch (error) {
    if (fsCode(error) === "ENOENT") return false;
    mapFsError(error);
  }
}

export async function nextFreeName(
  dirAbs: string,
  desiredName: string,
  isDir: boolean,
): Promise<string> {
  for (const candidate of conflictCandidates(desiredName, isDir)) {
    if (!(await probeExisting(join(dirAbs, candidate)))) return candidate;
  }
  throw conflict();
}

export function kindOfStat(stat: Stats): FileKind {
  if (stat.isDirectory()) return "dir";
  if (stat.isFile()) return "file";
  if (stat.isSymbolicLink()) return "symlink";
  return "other";
}

function entryFromStat(name: string, rel: string, stat: Stats): FileEntry {
  const kind = kindOfStat(stat);
  return {
    name,
    path: rel,
    kind,
    size: kind === "file" ? stat.size : null,
    modifiedAt: Math.trunc(stat.mtimeMs),
    share: null,
  };
}

/** Confine and lstat a non-root entry without ever traversing a symlink. */
export async function resolveEntryAbs(
  workspace: Workspace,
  segments: readonly string[],
): Promise<{ abs: string; stat: Stats; rel: string; name: string; parentRel: string }> {
  const parsed = workspace.parseSegments(segments.join("/"), { allowRoot: false });
  const parentAbs = await workspace.resolveDir(parsed.slice(0, -1));
  const name = parsed[parsed.length - 1] ?? "";
  const abs = join(parentAbs, name);
  const stat = await lstat(abs).catch(mapFsError);
  const parentRel = parsed.slice(0, -1).join("/");
  return { abs, stat, rel: parsed.join("/"), name, parentRel };
}

/** Single FIFO chain; a rejected task never blocks or poisons the next one. */
export class MutationQueue {
  private tail: Promise<void> = Promise.resolve();

  run<T>(task: () => Promise<T> | T): Promise<T> {
    const result = this.tail.then(task, task);
    this.tail = result.then(
      () => {},
      () => {},
    );
    return result;
  }
}

export class Mutations {
  private readonly renameImpl: RenameImpl;

  constructor(
    private readonly workspace: Workspace,
    private readonly shares: ShareService,
    private readonly queue: MutationQueue,
    renameImpl: RenameImpl = rename,
  ) {
    this.renameImpl = renameImpl;
  }

  createFolder(parentSegments: readonly string[], name: unknown): Promise<FileEntry> {
    return this.queue.run(async () => {
      const dirAbs = await this.workspace.resolveDir(parentSegments);
      const valid = validateEntryName(name, { atRoot: parentSegments.length === 0 });
      const targetAbs = join(dirAbs, valid);
      if (await probeExisting(targetAbs)) throw conflict();
      try {
        await mkdir(targetAbs);
      } catch (error) {
        mapFsError(error);
      }
      const stat = await lstat(targetAbs).catch(mapFsError);
      return entryFromStat(valid, [...parentSegments, valid].join("/"), stat);
    });
  }

  renameEntry(segments: readonly string[], newName: unknown): Promise<FileEntry> {
    return this.queue.run(async () => {
      const source = await resolveEntryAbs(this.workspace, segments);
      const valid = validateEntryName(newName, { atRoot: source.parentRel === "" });
      const newRel = source.parentRel === "" ? valid : `${source.parentRel}/${valid}`;
      if (valid === source.name) return entryFromStat(source.name, source.rel, source.stat);

      const targetAbs = join(dirname(source.abs), valid);
      try {
        // Number inodes lose precision on NTFS (~1e17 > 2^53); bigint keeps them exact.
        const targetStat = await lstat(targetAbs, { bigint: true });
        const sourceStat = await lstat(source.abs, { bigint: true });
        if (sourceStat.dev !== targetStat.dev || sourceStat.ino !== targetStat.ino) {
          throw conflict();
        }
      } catch (error) {
        if (error instanceof WorkspaceError) throw error;
        if (fsCode(error) !== "ENOENT") mapFsError(error);
      }
      try {
        await rename(source.abs, targetAbs);
      } catch (error) {
        mapFsError(error);
      }
      this.shares.rewriteSharePaths(source.rel, newRel);
      const stat = await lstat(targetAbs).catch(mapFsError);
      return entryFromStat(valid, newRel, stat);
    });
  }

  /** No-clobber commit of a staged file, via link+unlink with a rename fallback. */
  commitStagedFile(
    tempAbs: string,
    destDirSegments: readonly string[],
    desiredName: string,
  ): Promise<string> {
    return this.queue.run(async () => {
      const dirAbs = await this.workspace.resolveDir(destDirSegments);
      validateEntryName(desiredName, { atRoot: destDirSegments.length === 0 });
      for (const candidate of conflictCandidates(desiredName, false)) {
        const finalAbs = join(dirAbs, candidate);
        if (await probeExisting(finalAbs)) continue;
        let committed = false;
        try {
          await link(tempAbs, finalAbs);
          await unlink(tempAbs).catch(() => {});
          committed = true;
        } catch (error) {
          const code = fsCode(error);
          if (code === "EEXIST") continue;
          if (code !== "EPERM" && code !== "EOPNOTSUPP" && code !== "ENOSYS" && code !== "EXDEV") {
            mapFsError(error);
          }
        }
        if (!committed) {
          if (await probeExisting(finalAbs)) continue;
          try {
            await rename(tempAbs, finalAbs);
          } catch (error) {
            if (fsCode(error) === "EEXIST") continue;
            mapFsError(error);
          }
        }
        return [...destDirSegments, candidate].join("/");
      }
      throw conflict();
    });
  }

  /** No-clobber commit of a staged file, directory or symlink via one rename. */
  commitStagedItem(
    stageAbs: string,
    destDirSegments: readonly string[],
    desiredName: string,
  ): Promise<string> {
    return this.queue.run(async () => {
      const dirAbs = await this.workspace.resolveDir(destDirSegments);
      validateEntryName(desiredName, { atRoot: destDirSegments.length === 0 });
      const stageStat = await lstat(stageAbs).catch(mapFsError);
      for (const candidate of conflictCandidates(desiredName, stageStat.isDirectory())) {
        const finalAbs = join(dirAbs, candidate);
        if (await probeExisting(finalAbs)) continue;
        try {
          await this.renameImpl(stageAbs, finalAbs);
        } catch (error) {
          if (fsCode(error) === "EEXIST") continue;
          mapFsError(error);
        }
        return [...destDirSegments, candidate].join("/");
      }
      throw conflict();
    });
  }

  /** Unlink/rmdir one entry and remove its shares in the same queued step. */
  removeOne(relPath: string, kind: FileKind): Promise<void> {
    return this.queue.run(async () => {
      const parsed = this.workspace.parseSegments(relPath, { allowRoot: false });
      const parentAbs = await this.workspace.resolveDir(parsed.slice(0, -1));
      const abs = join(parentAbs, parsed[parsed.length - 1] ?? "");
      try {
        if (kind === "dir") await rmdir(abs);
        else await unlink(abs);
      } catch (error) {
        const code = fsCode(error);
        if (code !== "ENOENT" && code !== "ENOTDIR") mapFsError(error);
      }
      this.shares.removeSharesUnder(relPath);
    });
  }

  /** Queued prefix-exact share-path rewrite (used by the EXDEV move fallback). */
  rewriteSharePaths(oldPath: string, newPath: string): Promise<void> {
    return this.queue.run(() => {
      this.shares.rewriteSharePaths(oldPath, newPath);
    });
  }

  /** No-clobber same-FS rename with share-path sync; EXDEV propagates unchanged. */
  moveSameFs(
    segments: readonly string[],
    destDirSegments: readonly string[],
    renameImpl?: RenameImpl,
  ): Promise<{ relPath: string }> {
    return this.queue.run(async () => {
      const source = await resolveEntryAbs(this.workspace, segments);
      const destAbs = await this.workspace.resolveDir(destDirSegments);
      const finalName = await nextFreeName(destAbs, source.name, source.stat.isDirectory());
      const finalRel =
        destDirSegments.length === 0 ? finalName : `${destDirSegments.join("/")}/${finalName}`;
      if (finalRel === source.rel) return { relPath: source.rel };
      const impl = renameImpl ?? this.renameImpl;
      try {
        await impl(source.abs, join(destAbs, finalName));
      } catch (error) {
        mapFsError(error);
      }
      this.shares.rewriteSharePaths(source.rel, finalRel);
      return { relPath: finalRel };
    });
  }
}

export type WalkItem = { abs: string; rel: string; stat: Stats };

/** Pre-order walk using lstat/readdir(withFileTypes); symlinks are always leaves. */
export async function walkTree(
  abs: string,
  rel: string,
  out: WalkItem[] = [],
): Promise<WalkItem[]> {
  const stat = await lstat(abs).catch(mapFsError);
  out.push({ abs, rel, stat });
  if (stat.isDirectory()) {
    let dirents: Dirent[];
    try {
      dirents = await readdir(abs, { withFileTypes: true });
    } catch (error) {
      mapFsError(error);
    }
    for (const dirent of dirents) {
      await walkTree(
        join(abs, dirent.name),
        rel === "" ? dirent.name : `${rel}/${dirent.name}`,
        out,
      );
    }
  }
  return out;
}

/** Recreate a symlink from its target string without following it. */
export async function stageSymlink(targetAbs: string, stageAbs: string): Promise<void> {
  const target = await readlink(targetAbs).catch(mapFsError);
  try {
    await symlink(target, stageAbs, process.platform === "win32" ? "file" : undefined);
  } catch (error) {
    mapFsError(error);
  }
}

import { mkdir, mkdtemp, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Workspace, WorkspaceError } from "../../src/server/workspace.js";

let root: string;
let workspace: Workspace;

async function write(relPath: string, content = "x"): Promise<string> {
  const abs = join(root, ...relPath.split("/"));
  await mkdir(join(abs, ".."), { recursive: true });
  await writeFile(abs, content);
  return abs;
}

function statusOf(fn: () => unknown): number | undefined {
  try {
    fn();
    return undefined;
  } catch (error) {
    expect(error).toBeInstanceOf(WorkspaceError);
    return (error as WorkspaceError).statusCode;
  }
}

async function asyncStatusOf(fn: () => Promise<unknown>): Promise<number | undefined> {
  try {
    await fn();
    return undefined;
  } catch (error) {
    expect(error).toBeInstanceOf(WorkspaceError);
    return (error as WorkspaceError).statusCode;
  }
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "stored-ws-"));
  workspace = new Workspace(root);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("Workspace.parseSegments", () => {
  it("allows root only when requested", () => {
    expect(workspace.parseSegments(undefined, { allowRoot: true })).toEqual([]);
    expect(workspace.parseSegments("", { allowRoot: true })).toEqual([]);
    expect(statusOf(() => workspace.parseSegments(undefined, { allowRoot: false }))).toBe(400);
    expect(statusOf(() => workspace.parseSegments("", { allowRoot: false }))).toBe(400);
  });

  it("rejects traversal, absolute paths, empty segments, backslashes and controls", () => {
    const invalid = [
      "/etc",
      "a/",
      "/",
      "a//b",
      "a/../b",
      "..",
      ".",
      "a/./b",
      "a\\b",
      "a/\0b",
      "a/\u0001b",
      "a/\u007fb",
    ];
    for (const input of invalid) {
      expect(
        statusOf(() => workspace.parseSegments(input, { allowRoot: true })),
        input,
      ).toBe(400);
    }
  });

  it("hides reserved .stored at the root with 404, but allows it in subfolders", () => {
    expect(statusOf(() => workspace.parseSegments(".stored", { allowRoot: true }))).toBe(404);
    expect(
      statusOf(() => workspace.parseSegments(".stored/secret.txt", { allowRoot: false })),
    ).toBe(404);
    expect(workspace.parseSegments("sub/.stored/file.txt", { allowRoot: false })).toEqual([
      "sub",
      ".stored",
      "file.txt",
    ]);
  });
});

describe("Workspace listing and resolution", () => {
  it("lists nested dirs, unicode/space names, dotfiles, empty files and hides root .stored", async () => {
    await write("b.txt", "hello");
    await write("a folder/notes.txt", "abc");
    await write("empty.bin", "");
    await write(".env", "SECRET=1");
    await write(".stored/secret.txt", "hidden");
    await write("sub/.stored/allowed.txt", "visible");
    await mkdir(join(root, "Zebra"));
    const fixed = new Date("2025-01-02T03:04:05.678Z");
    await utimes(join(root, "b.txt"), fixed, fixed);

    const listing = await workspace.list([]);
    expect(listing.path).toBe("");
    expect(listing.parent).toBeNull();
    expect(listing.entries.map((entry) => entry.name)).toEqual(
      [".env", "Zebra", "a folder", "empty.bin", "sub", "b.txt"].sort((a, b) =>
        a.localeCompare(b, "en"),
      ),
    );
    expect(listing.entries.find((entry) => entry.name === ".stored")).toBeUndefined();
    expect(listing.entries.find((entry) => entry.name === "b.txt")).toEqual({
      name: "b.txt",
      path: "b.txt",
      kind: "file",
      size: 5,
      modifiedAt: Math.trunc(fixed.getTime()),
      share: null,
    });
    expect(listing.entries.find((entry) => entry.name === "empty.bin")?.size).toBe(0);
    expect(listing.entries.find((entry) => entry.name === "Zebra")).toMatchObject({
      kind: "dir",
      size: null,
      path: "Zebra",
      share: null,
    });

    const sub = await workspace.list(["a folder"]);
    expect(sub.path).toBe("a folder");
    expect(sub.parent).toBe("");
    expect(sub.entries).toEqual([
      {
        name: "notes.txt",
        path: "a folder/notes.txt",
        kind: "file",
        size: 3,
        modifiedAt: expect.any(Number),
        share: null,
      },
    ]);
    expect(await asyncStatusOf(() => workspace.list(["a folder", "notes.txt"]))).toBe(404);
    expect(await asyncStatusOf(() => workspace.list(["missing"]))).toBe(404);
    expect(await asyncStatusOf(() => workspace.list([".stored"]))).toBe(404);

    const inner = await workspace.list(["sub", ".stored"]);
    expect(inner.entries.map((entry) => entry.path)).toEqual(["sub/.stored/allowed.txt"]);
    expect((await workspace.list(["sub", ".stored"])).parent).toBe("sub");
  });

  it("opens regular files with matching metadata", async () => {
    const abs = await write("dir/héllo file.txt", "hello");
    const fixed = new Date("2024-06-07T08:09:10.111Z");
    await utimes(abs, fixed, fixed);

    const opened = await workspace.openFile(["dir", "héllo file.txt"]);
    expect(opened.name).toBe("héllo file.txt");
    expect(opened.absPath).toBe(abs);
    expect(opened.size).toBe(5);
    expect(opened.mtimeMs).toBe(fixed.getTime());
    await opened.handle.close();

    expect(await asyncStatusOf(() => workspace.openFile([]))).toBe(404);
    expect(await asyncStatusOf(() => workspace.openFile(["dir"]))).toBe(404);
    expect(await asyncStatusOf(() => workspace.openFile(["missing.txt"]))).toBe(404);
    expect(await asyncStatusOf(() => workspace.resolveDir(["dir", "héllo file.txt"]))).toBe(404);
  });
});

describe("Workspace symlink policy", () => {
  it("lists symlinks as opaque entries and never traverses them", async () => {
    const targetFile = await write("real.txt", "secret");
    await mkdir(join(root, "realDir"));
    await write("realDir/inside.txt", "inside");
    await symlink(targetFile, join(root, "link.txt"), "file");
    await symlink(join(root, "realDir"), join(root, "linkDir"), "dir");
    await mkdir(join(root, "sub"));
    await symlink(targetFile, join(root, "sub", "inner-link.txt"), "file");

    const listing = await workspace.list([]);
    expect(listing.entries.find((entry) => entry.name === "link.txt")).toMatchObject({
      kind: "symlink",
      size: null,
      path: "link.txt",
    });
    expect(listing.entries.find((entry) => entry.name === "linkDir")?.kind).toBe("symlink");
    expect(
      (await workspace.list(["sub"])).entries.find((e) => e.name === "inner-link.txt")?.kind,
    ).toBe("symlink");

    expect(await asyncStatusOf(() => workspace.openFile(["link.txt"]))).toBe(404);
    expect(await asyncStatusOf(() => workspace.openFile(["linkDir", "inside.txt"]))).toBe(404);
    expect(await asyncStatusOf(() => workspace.openFile(["sub", "inner-link.txt"]))).toBe(404);
    expect(await asyncStatusOf(() => workspace.resolveDir(["linkDir"]))).toBe(404);
    expect(await asyncStatusOf(() => workspace.resolveDir(["link.txt"]))).toBe(404);

    const file = await workspace.openFile(["real.txt"]);
    expect(file.size).toBe(6);
    await file.handle.close();
  });

  it("fails clearly when the workspace root cannot be created", async () => {
    const blocker = join(root, "blocker");
    await writeFile(blocker, "not a directory");
    expect(() => new Workspace(blocker)).toThrow(/Cannot create workspace root/);
  });
});

import { describe, expect, it } from "vitest";
import {
  baseName,
  destinationProblem,
  parentOf,
  renameSelectionEnd,
  validateEntryName,
} from "../../src/client/entryValidation";

describe("validateEntryName", () => {
  it.each([
    ["", "Enter a name."],
    [".", "That name isn't allowed."],
    ["..", "That name isn't allowed."],
    ["a/b", "Names can't contain / or \\"],
    ["a\\b", "Names can't contain / or \\"],
    ["a\u0001b", "That name isn't allowed."],
    ["a\u007fb", "That name isn't allowed."],
    ["a".repeat(256), "That name is too long."],
    ["é".repeat(128), "That name is too long."],
  ])("rejects %j with the server message", (name, message) => {
    expect(() => validateEntryName(name, { atRoot: false })).toThrow(message);
  });

  it("reserves .stored only at the workspace root", () => {
    expect(() => validateEntryName(".stored", { atRoot: true })).toThrow("That name is reserved.");
    expect(validateEntryName(".stored", { atRoot: false })).toBe(".stored");
  });

  it("accepts ordinary names up to 255 UTF-8 bytes", () => {
    expect(validateEntryName("My folder (1).txt", { atRoot: true })).toBe("My folder (1).txt");
    expect(validateEntryName("é".repeat(127), { atRoot: true })).toBe("é".repeat(127));
  });
});

describe("path helpers", () => {
  it("splits parent and base names", () => {
    expect(parentOf("")).toBe("");
    expect(parentOf("a.txt")).toBe("");
    expect(parentOf("a/b/c.txt")).toBe("a/b");
    expect(baseName("")).toBe("");
    expect(baseName("a.txt")).toBe("a.txt");
    expect(baseName("a/b/c.txt")).toBe("c.txt");
  });
});

describe("destinationProblem", () => {
  it("blocks moving an item to its current parent", () => {
    expect(destinationProblem("move", "a/b.txt", "file", "a")).toBe(
      "This is where it already lives — open another folder.",
    );
    expect(destinationProblem("move", "a.txt", "file", "")).toBe(
      "This is where it already lives — open another folder.",
    );
  });

  it("allows copying into the same folder", () => {
    expect(destinationProblem("copy", "a/b.txt", "file", "a")).toBeNull();
    expect(destinationProblem("copy", "a.txt", "file", "")).toBeNull();
  });

  it("blocks moving or copying a folder into itself or a descendant", () => {
    expect(destinationProblem("move", "folder", "dir", "folder")).toBe(
      "You can't move a folder into itself.",
    );
    expect(destinationProblem("copy", "a/folder", "dir", "a/folder/sub")).toBe(
      "You can't copy a folder into itself.",
    );
    expect(destinationProblem("move", "a/folder", "dir", "a")).toBe(
      "This is where it already lives — open another folder.",
    );
  });

  it("allows other destinations for files and symlinks", () => {
    expect(destinationProblem("move", "a/link", "symlink", "a/link/inner")).toBeNull();
    expect(destinationProblem("move", "a/file.txt", "file", "dest")).toBeNull();
  });
});

describe("renameSelectionEnd", () => {
  it.each([
    ["photo.png", "file", 5],
    ["archive.tar.gz", "file", 11],
    [".env", "file", 4],
    ["file.", "file", 5],
    ["README", "file", 6],
    ["docs", "dir", 4],
    ["docs.v1", "dir", 7],
    ["link.png", "symlink", 8],
    ["item.bin", "other", 8],
  ] as const)("selects %j (%s) through %i", (name, kind, end) => {
    expect(renameSelectionEnd(name, kind)).toBe(end);
  });
});

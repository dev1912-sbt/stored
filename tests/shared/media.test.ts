import { describe, expect, it } from "vitest";
import {
  extensionOf,
  INLINE_EXTS,
  isInlineAllowed,
  MIME_BY_EXT,
  mimeForName,
  previewKindForName,
} from "../../src/shared/media.js";

describe("shared/media", () => {
  it("extracts lowercased extensions and ignores dotfiles without a second dot", () => {
    expect(extensionOf("archive.tar.gz")).toBe("gz");
    expect(extensionOf("Photo.PNG")).toBe("png");
    expect(extensionOf(".env")).toBe("");
    expect(extensionOf(".gitignore")).toBe("");
    expect(extensionOf(".hidden.txt")).toBe("txt");
    expect(extensionOf("noext")).toBe("");
    expect(extensionOf("trailing.")).toBe("");
    expect(extensionOf(".")).toBe("");
  });

  it("maps only allowlisted passive types", () => {
    expect(INLINE_EXTS).toHaveLength(22);
    expect(Object.keys(MIME_BY_EXT).sort()).toEqual([...INLINE_EXTS].sort());
    expect(mimeForName("a.png")).toBe("image/png");
    expect(mimeForName("a.JPEG")).toBe("image/jpeg");
    expect(mimeForName("a.mp4")).toBe("video/mp4");
    expect(mimeForName("a.mov")).toBe("video/quicktime");
    expect(mimeForName("a.m4v")).toBe("video/x-m4v");
    expect(mimeForName("a.mp3")).toBe("audio/mpeg");
    expect(mimeForName("a.m4a")).toBe("audio/mp4");
    expect(mimeForName("a.pdf")).toBe("application/pdf");
    expect(mimeForName("a.md")).toBe("text/plain; charset=utf-8");
    expect(mimeForName("a.json")).toBe("application/json");
    expect(mimeForName("a.html")).toBe("application/octet-stream");
    expect(mimeForName("a.svg")).toBe("application/octet-stream");
    expect(mimeForName("a.bin")).toBe("application/octet-stream");
    expect(mimeForName(".env")).toBe("application/octet-stream");
  });

  it("allows inline only for mapped types", () => {
    expect(isInlineAllowed("pic.webp")).toBe(true);
    expect(isInlineAllowed("song.flac")).toBe(true);
    expect(isInlineAllowed("doc.pdf")).toBe(true);
    expect(isInlineAllowed("notes.csv")).toBe(true);
    expect(isInlineAllowed("page.html")).toBe(false);
    expect(isInlineAllowed("icon.svg")).toBe(false);
    expect(isInlineAllowed("script.js")).toBe(false);
    expect(isInlineAllowed(".env")).toBe(false);
  });

  it("classifies preview kinds", () => {
    expect(previewKindForName("a.avif")).toBe("image");
    expect(previewKindForName("a.webm")).toBe("video");
    expect(previewKindForName("a.wav")).toBe("audio");
    expect(previewKindForName("a.pdf")).toBe("pdf");
    for (const ext of ["txt", "log", "md", "csv", "json"]) {
      expect(previewKindForName(`a.${ext}`)).toBe("text");
    }
    expect(previewKindForName("a.html")).toBe("none");
    expect(previewKindForName("a.svg")).toBe("none");
    expect(previewKindForName(".env")).toBe("none");
  });
});

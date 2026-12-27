import { describe, expect, it } from "vitest";
import { buildFolderUrl, ERROR_CODES, parseAppPath, safeNext } from "../../src/shared/routes";

describe("parseAppPath", () => {
  it("parses fixed routes", () => {
    expect(parseAppPath("/login")).toEqual({ name: "login" });
    expect(parseAppPath("/set-password")).toEqual({ name: "set-password" });
    expect(parseAppPath("/settings")).toEqual({ name: "settings" });
    expect(parseAppPath("/files")).toEqual({ name: "files", segments: [] });
  });

  it("round-trips names with spaces, Unicode and punctuation", () => {
    const names = ["Photos", "a b.jpg", "日本語", "café", "a#b", "what?.txt", "100%.pdf"];
    expect(parseAppPath(buildFolderUrl(names))).toEqual({ name: "files", segments: names });
    expect(buildFolderUrl([])).toBe("/files");
  });

  it("tolerates a single trailing slash but rejects invalid segments", () => {
    expect(parseAppPath("/files/")).toEqual({ name: "files", segments: [] });
    expect(parseAppPath("/files/Photos/")).toEqual({ name: "files", segments: ["Photos"] });
    expect(parseAppPath("/login/")).toEqual({ name: "login" });

    for (const path of [
      "/",
      "/files//a",
      "/files/./a",
      "/files/../a",
      "/files/..",
      "/files/a/%ZZ",
      "/files/a%2Fb",
      "/files//",
      "/login/extra",
      "/unknown",
    ]) {
      expect(parseAppPath(path), path).toEqual({ name: "not-found" });
    }
  });
});

describe("safeNext", () => {
  it("keeps single-leading-slash internal paths", () => {
    expect(safeNext("/files/Photos/a%20b.jpg?q=1")).toBe("/files/Photos/a%20b.jpg?q=1");
    expect(safeNext("/settings")).toBe("/settings");
  });

  it("falls back to /files for unsafe or missing targets", () => {
    for (const next of [null, undefined, "", "files", "//evil.example/x", "/\\evil", "/a\nb"]) {
      expect(safeNext(next), String(next)).toBe("/files");
    }
  });
});

describe("ERROR_CODES", () => {
  it("exposes the shared API error codes", () => {
    expect(ERROR_CODES).toEqual({
      badRequest: "bad_request",
      unauthorized: "unauthorized",
      passwordChangeRequired: "password_change_required",
      forbidden: "forbidden",
      notFound: "not_found",
      conflict: "conflict",
      payloadTooLarge: "payload_too_large",
      diskFull: "disk_full",
      rateLimited: "rate_limited",
      unsupportedMediaType: "unsupported_media_type",
      internal: "internal",
    });
  });
});

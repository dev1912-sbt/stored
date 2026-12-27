import { describe, expect, it } from "vitest";
import { formatBytes, formatModified } from "../../src/client/format";

describe("formatBytes", () => {
  it.each([
    [0, "0 B"],
    [1, "1 B"],
    [999, "999 B"],
    [1024, "1.0 KB"],
    [1234, "1.2 KB"],
    [1024 * 1024 * 3.4, "3.4 MB"],
    [1024 * 1024 * 1024 * 1.1, "1.1 GB"],
    [-1, "—"],
    [Number.NaN, "—"],
  ])("formatBytes(%s) -> %s", (input, expected) => {
    expect(formatBytes(input)).toBe(expected);
  });
});

describe("formatModified", () => {
  it("formats a short absolute date in English", () => {
    expect(formatModified(Date.UTC(2026, 11, 24, 12))).toBe("Dec 24, 2026");
  });

  it("returns an em dash for an invalid timestamp", () => {
    expect(formatModified(Number.NaN)).toBe("—");
  });
});

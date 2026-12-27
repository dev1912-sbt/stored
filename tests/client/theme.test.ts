import { describe, expect, it } from "vitest";
import {
  normalizeThemePreference,
  resolveTheme,
  THEME_COLORS,
  THEME_STORAGE_KEY,
} from "../../src/client/theme";

describe("theme preference normalization", () => {
  it("uses the documented localStorage key", () => {
    expect(THEME_STORAGE_KEY).toBe("stored.theme");
  });

  it("accepts only exact valid preferences", () => {
    expect(normalizeThemePreference("system")).toBe("system");
    expect(normalizeThemePreference("light")).toBe("light");
    expect(normalizeThemePreference("dark")).toBe("dark");
  });

  it("falls back to system for any other value", () => {
    const invalid: unknown[] = [
      null,
      undefined,
      "",
      "System",
      "LIGHT",
      "Dark",
      "dark ",
      "blue",
      0,
      1,
      true,
      {},
      { value: "dark" },
      [],
    ];
    for (const value of invalid) {
      expect(normalizeThemePreference(value)).toBe("system");
    }
  });
});

describe("resolveTheme", () => {
  it("maps the full preference × system matrix", () => {
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("light", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("dark", true)).toBe("dark");
  });
});

describe("THEME_COLORS", () => {
  it("matches the ADR theme-color values", () => {
    expect(THEME_COLORS).toEqual({ light: "#F7F7F4", dark: "#121418" });
  });
});

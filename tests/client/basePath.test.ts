import { describe, expect, it } from "vitest";
import {
  current,
  parseRuntimeConfig,
  resolveAppUrl,
  stripBase,
  withBase,
} from "../../src/client/basePath";

describe("parseRuntimeConfig", () => {
  it("parses valid root and prefixed configs", () => {
    expect(parseRuntimeConfig('{"basePath":"","publicUrl":null}')).toEqual({
      basePath: "",
      publicUrl: null,
    });
    expect(
      parseRuntimeConfig('{"basePath":"/stored","publicUrl":"https://example.com/stored"}'),
    ).toEqual({
      basePath: "/stored",
      publicUrl: "https://example.com/stored",
    });
    expect(
      parseRuntimeConfig('{"basePath":"/a/b_c~1.2","publicUrl":"http://127.0.0.1:3000/a/b_c~1.2"}'),
    ).toEqual({
      basePath: "/a/b_c~1.2",
      publicUrl: "http://127.0.0.1:3000/a/b_c~1.2",
    });
  });

  it("falls back to root config for null, invalid JSON and invalid shapes", () => {
    for (const text of [
      null,
      "",
      "{",
      "[]",
      "null",
      '"str"',
      "{}",
      '{"basePath":""}',
      '{"basePath":"/stored"}',
      '{"basePath":"stored","publicUrl":null}',
      '{"basePath":"/a//b","publicUrl":null}',
      '{"basePath":"/a/./b","publicUrl":null}',
      '{"basePath":"/a%20b","publicUrl":null}',
      '{"basePath":"/a b","publicUrl":null}',
      '{"basePath":"/stored","publicUrl":"ftp://example.com"}',
      '{"basePath":"/stored","publicUrl":"/relative"}',
      '{"basePath":123,"publicUrl":null}',
    ]) {
      expect(parseRuntimeConfig(text), String(text)).toEqual({ basePath: "", publicUrl: null });
    }
  });

  it("returns root config in node env without a document", () => {
    expect(current()).toEqual({ basePath: "", publicUrl: null });
  });
});

describe("withBase", () => {
  it("leaves paths unchanged at root", () => {
    expect(withBase("/", "")).toBe("/");
    expect(withBase("/files", "")).toBe("/files");
    expect(withBase("/files?x=1", "")).toBe("/files?x=1");
    expect(withBase("/api/events", "")).toBe("/api/events");
  });

  it("prefixes app-relative paths under a base path", () => {
    expect(withBase("/", "/stored")).toBe("/stored/");
    expect(withBase("/files", "/stored")).toBe("/stored/files");
    expect(withBase("/files?x=1", "/stored")).toBe("/stored/files?x=1");
    expect(withBase("/api/events", "/stored")).toBe("/stored/api/events");
    expect(withBase("relative", "/stored")).toBe("relative");
  });
});

describe("stripBase", () => {
  it("strips the base path boundary-aware", () => {
    expect(stripBase("/stored", "/stored")).toBe("/");
    expect(stripBase("/stored/", "/stored")).toBe("/");
    expect(stripBase("/stored/files", "/stored")).toBe("/files");
    expect(stripBase("/stored/files/a%20b", "/stored")).toBe("/files/a%20b");
    expect(stripBase("/storedfoo", "/stored")).toBe("/storedfoo");
    expect(stripBase("/storedx/files", "/stored")).toBe("/storedx/files");
    expect(stripBase("/files", "/stored")).toBe("/files");
  });

  it("leaves paths unchanged at root", () => {
    expect(stripBase("/", "")).toBe("/");
    expect(stripBase("/files", "")).toBe("/files");
  });
});

describe("resolveAppUrl", () => {
  it("prefers publicUrl and falls back to origin + basePath", () => {
    expect(
      resolveAppUrl(
        { basePath: "/stored", publicUrl: "https://example.com/stored" },
        "http://127.0.0.1:3000",
      ),
    ).toBe("https://example.com/stored");
    expect(resolveAppUrl({ basePath: "/stored", publicUrl: null }, "http://127.0.0.1:3000")).toBe(
      "http://127.0.0.1:3000/stored",
    );
    expect(resolveAppUrl({ basePath: "", publicUrl: null }, "http://127.0.0.1:3000")).toBe(
      "http://127.0.0.1:3000",
    );
  });
});

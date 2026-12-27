import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/server/config.js";

describe("loadConfig", () => {
  it("provides defaults", () => {
    const config = loadConfig({});
    expect(config.port).toBe(3000);
    expect(config.dataDir).toBe(resolve("/data"));
    expect(config.workspaceDir).toBe(resolve("/workspace"));
    expect(config.publicUrl).toBeNull();
    expect(config.basePath).toBe("");
    expect(config.trustProxy).toBe(false);
    expect(config.adminPassword).toBeNull();
    expect(config.maxUploadBytes).toBeNull();
    expect(config.clientDir).toContain("client");
  });

  it("parses PORT", () => {
    expect(loadConfig({ PORT: "4311" }).port).toBe(4311);
    for (const value of ["0", "65536", "-1", "abc", "12.5", " 3000"]) {
      expect(() => loadConfig({ PORT: value }), value).toThrow(/Invalid PORT/);
    }
  });

  it("parses STORED_DATA_DIR and STORED_WORKSPACE_DIR as absolute paths", () => {
    const config = loadConfig({ STORED_DATA_DIR: "./data", STORED_WORKSPACE_DIR: "./workspace" });
    expect(config.dataDir).toBe(resolve("./data"));
    expect(config.workspaceDir).toBe(resolve("./workspace"));
    expect(loadConfig({ STORED_DATA_DIR: "", STORED_WORKSPACE_DIR: "" }).dataDir).toBe(
      resolve("/data"),
    );
  });

  it("parses STORED_ADMIN_PASSWORD and never mentions it in errors", () => {
    expect(loadConfig({ STORED_ADMIN_PASSWORD: "" }).adminPassword).toBeNull();
    expect(loadConfig({ STORED_ADMIN_PASSWORD: "secret-starting-password" }).adminPassword).toBe(
      "secret-starting-password",
    );
    expect(() => loadConfig({ STORED_ADMIN_PASSWORD: "s3cret", PORT: "bad" })).toThrow(
      /Invalid PORT/,
    );
  });

  it("parses STORED_PUBLIC_URL origin forms", () => {
    const origin = loadConfig({ STORED_PUBLIC_URL: "https://files.example.com/" });
    expect(origin.publicUrl).toBe("https://files.example.com");
    expect(origin.basePath).toBe("");
    const rootSlashes = loadConfig({ STORED_PUBLIC_URL: "http://127.0.0.1:3000///" });
    expect(rootSlashes.publicUrl).toBe("http://127.0.0.1:3000");
    expect(rootSlashes.basePath).toBe("");
    expect(loadConfig({ STORED_PUBLIC_URL: "https://files.example.com" }).basePath).toBe("");
    expect(loadConfig({ STORED_PUBLIC_URL: "" }).publicUrl).toBeNull();
    expect(loadConfig({ STORED_PUBLIC_URL: "" }).basePath).toBe("");
  });

  it("parses STORED_PUBLIC_URL with an optional path prefix", () => {
    const single = loadConfig({ STORED_PUBLIC_URL: "https://example.com/stored/" });
    expect(single.publicUrl).toBe("https://example.com/stored");
    expect(single.basePath).toBe("/stored");

    const multi = loadConfig({ STORED_PUBLIC_URL: "https://example.com/a/b_c~1.2//" });
    expect(multi.publicUrl).toBe("https://example.com/a/b_c~1.2");
    expect(multi.basePath).toBe("/a/b_c~1.2");
  });

  it("rejects invalid STORED_PUBLIC_URL without echoing the value", () => {
    const cases: Array<[string, string]> = [
      ["ftp://example.com", "expected an absolute http or https URL."],
      ["not-a-url", "expected an absolute http or https URL."],
      ["https://", "expected an absolute http or https URL."],
      ["https://user:secret@example.com", "credentials are not allowed."],
      ["https://user@example.com/stored", "credentials are not allowed."],
      [
        "https://example.com/stored?token=secret-value",
        "a query string or fragment is not allowed.",
      ],
      ["https://example.com/stored#secret-fragment", "a query string or fragment is not allowed."],
      ["https://example.com/healthz", "path must be /-separated segments"],
      ["https://example.com/a//b", "path must be /-separated segments"],
      ["https://example.com/a/./b", "path must be /-separated segments"],
      ["https://example.com/a/../b", "path must be /-separated segments"],
      ["https://example.com/a%20b", "path must be /-separated segments"],
      ["https://example.com/a b", "path must be /-separated segments"],
      ["https://example.com/a!/b", "path must be /-separated segments"],
      ["https://example.com\\stored", "backslashes are not allowed."],
      ["https://example.com\\..\\x", "backslashes are not allowed."],
      ["https://example.com/stored\\x", "backslashes are not allowed."],
    ];
    for (const [value, message] of cases) {
      let error: unknown;
      try {
        loadConfig({ STORED_PUBLIC_URL: value });
      } catch (cause) {
        error = cause;
      }
      expect(error, value).toBeInstanceOf(Error);
      const text = (error as Error).message;
      expect(text.startsWith("Invalid STORED_PUBLIC_URL: "), value).toBe(true);
      expect(text, value).toContain(message);
      expect(text, value).not.toContain(value);
      expect(text, value).not.toContain("secret");
      expect(text, value).not.toContain("user");
      expect(text, value).not.toContain("token");
    }
  });

  it("parses STORED_TRUST_PROXY IP/CIDR lists and rejects hops and other invalid values", () => {
    expect(loadConfig({ STORED_TRUST_PROXY: "" }).trustProxy).toBe(false);
    expect(loadConfig({ STORED_TRUST_PROXY: "127.0.0.1, ::1" }).trustProxy).toEqual([
      "127.0.0.1",
      "::1",
    ]);
    expect(loadConfig({ STORED_TRUST_PROXY: "172.18.0.0/16" }).trustProxy).toEqual([
      "172.18.0.0/16",
    ]);
    expect(loadConfig({ STORED_TRUST_PROXY: "10.0.0.0/8, 2001:db8::/32" }).trustProxy).toEqual([
      "10.0.0.0/8",
      "2001:db8::/32",
    ]);
    for (const value of [
      "1",
      "0",
      "true",
      "bogus value",
      ", ,",
      "127.0.0.1/bad",
      "10.0.0.0/33",
      "2001:db8::/129",
      "999.999.999.999",
    ]) {
      expect(() => loadConfig({ STORED_TRUST_PROXY: value }), value).toThrow(
        /Invalid STORED_TRUST_PROXY ".*": expected a comma-separated list of IP addresses or CIDRs/,
      );
    }
  });

  it("parses STORED_MAX_UPLOAD_BYTES", () => {
    expect(loadConfig({ STORED_MAX_UPLOAD_BYTES: "" }).maxUploadBytes).toBeNull();
    expect(loadConfig({ STORED_MAX_UPLOAD_BYTES: "1048576" }).maxUploadBytes).toBe(1048576);
    for (const value of ["0", "-5", "1.5", "abc", "99999999999999999999999"]) {
      expect(() => loadConfig({ STORED_MAX_UPLOAD_BYTES: value }), value).toThrow(
        /Invalid STORED_MAX_UPLOAD_BYTES/,
      );
    }
  });
});

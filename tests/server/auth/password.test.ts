import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "../../../src/server/auth/password.js";

describe("password", () => {
  it("hashes to self-describing Argon2id PHC string and verifies the password", () => {
    const hash = hashPassword("correct horse battery staple");
    expect(hash).toMatch(/^\$argon2id\$m=19456,t=2,p=1\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
    expect(verifyPassword("correct horse battery staple", hash)).toBe(true);
    expect(verifyPassword("correct horse battery staplE", hash)).toBe(false);
    expect(hashPassword("correct horse battery staple")).not.toBe(hash);
  });

  it("returns false for malformed or tampered stored hashes without throwing", () => {
    const hash = hashPassword("a-valid-password");
    const parts = hash.split("$");
    const tamperedTag = `${parts.slice(0, -1).join("$")}$${"A".repeat(parts[parts.length - 1]?.length ?? 32)}`;
    const badHashes = [
      "",
      "not-a-hash",
      "$argon2i$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAA",
      "$argon2id$m=19456,t=2,p=1,x=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAA",
      "$argon2id$m=0,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAA",
      "$argon2id$m=19456,t=2,p=0$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAA",
      "$argon2id$m=19456,t=2,p=1$short$AAAAAAAAAAAAAAAAAAAAAA",
      "$argon2id$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$short",
      tamperedTag,
    ];
    for (const bad of badHashes) {
      expect(() => verifyPassword("a-valid-password", bad)).not.toThrow();
      expect(verifyPassword("a-valid-password", bad), bad).toBe(false);
    }
  });
});

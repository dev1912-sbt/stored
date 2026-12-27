import { argon2Sync, randomBytes, timingSafeEqual } from "node:crypto";

export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 1024;

const ALGORITHM = "argon2id";
const MEMORY_KIB = 19456;
const PASSES = 2;
const PARALLELISM = 1;
const NONCE_BYTES = 16;
const TAG_BYTES = 32;
const MAX_MEMORY_KIB = 1_048_576;
const MAX_PASSES = 1000;
const MAX_PARALLELISM = 255;

const PHC_PATTERN = /^\$argon2id\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9_-]+)\$([A-Za-z0-9_-]+)$/;

export function hashPassword(plain: string): string {
  const nonce = randomBytes(NONCE_BYTES);
  const tag = argon2Sync(ALGORITHM, {
    message: plain,
    nonce,
    parallelism: PARALLELISM,
    tagLength: TAG_BYTES,
    memory: MEMORY_KIB,
    passes: PASSES,
  });
  return `$argon2id$m=${MEMORY_KIB},t=${PASSES},p=${PARALLELISM}$${nonce.toString("base64url")}$${tag.toString("base64url")}`;
}

export function verifyPassword(plain: string, stored: string): boolean {
  const match = PHC_PATTERN.exec(stored);
  if (!match) return false;
  const [memoryText = "", passesText = "", parallelismText = "", nonceText = "", tagText = ""] =
    match.slice(1);
  const memory = Number(memoryText);
  const passes = Number(passesText);
  const parallelism = Number(parallelismText);
  if (
    !Number.isSafeInteger(memory) ||
    memory < 8 * parallelism ||
    memory > MAX_MEMORY_KIB ||
    !Number.isSafeInteger(passes) ||
    passes < 1 ||
    passes > MAX_PASSES ||
    !Number.isSafeInteger(parallelism) ||
    parallelism < 1 ||
    parallelism > MAX_PARALLELISM
  ) {
    return false;
  }
  const nonce = Buffer.from(nonceText, "base64url");
  const expected = Buffer.from(tagText, "base64url");
  if (nonce.length !== NONCE_BYTES || expected.length !== TAG_BYTES) return false;
  try {
    const actual = argon2Sync(ALGORITHM, {
      message: plain,
      nonce,
      parallelism,
      tagLength: expected.length,
      memory,
      passes,
    });
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

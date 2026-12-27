import { createHash } from "node:crypto";
import type { ReadStream } from "node:fs";
import type { FileHandle } from "node:fs/promises";
import type { FastifyReply, FastifyRequest } from "fastify";
import { isInlineAllowed, mimeForName } from "../shared/media.js";

export interface RawFile {
  handle: FileHandle;
  name: string;
  size: number;
  mtimeMs: number;
}

export interface RawFileOptions {
  disposition: "inline" | "attachment";
}

type RangeOutcome =
  { kind: "ignore" } | { kind: "unsatisfiable" } | { kind: "valid"; start: number; end: number };

const ATTR_CHAR = /^[A-Za-z0-9!#$&+.^_`|~-]$/;
const CSP_SANDBOX = "sandbox; default-src 'none'; base-uri 'none'; form-action 'none'";

function closeQuietly(handle: FileHandle): Promise<void> {
  return handle.close().catch(() => {});
}

function etagFor(file: RawFile): string {
  const digest = createHash("sha256")
    .update(`${file.name}\0${file.size}\0${Math.trunc(file.mtimeMs)}`)
    .digest("hex");
  return `"${digest.slice(0, 16)}"`;
}

function asciiFallback(name: string): string {
  let out = "";
  for (const char of name) {
    const code = char.codePointAt(0) ?? 0;
    out += code >= 0x20 && code <= 0x7e && char !== '"' && char !== "\\" ? char : "_";
  }
  return out;
}

function rfc5987(name: string): string {
  const bytes = new TextEncoder().encode(name);
  let out = "";
  for (const byte of bytes) {
    const char = String.fromCharCode(byte);
    out += ATTR_CHAR.test(char) ? char : `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  return out;
}

function contentDisposition(disposition: RawFileOptions["disposition"], name: string): string {
  return `${disposition}; filename="${asciiFallback(name)}"; filename*=UTF-8''${rfc5987(name)}`;
}

function ifNoneMatch(header: string | string[] | undefined, etag: string): boolean {
  const value = Array.isArray(header) ? header.join(",") : header;
  if (value === undefined) return false;
  for (const item of value.split(",")) {
    const candidate = item.trim();
    if (candidate === "*") return true;
    const unweak = candidate.startsWith("W/") ? candidate.slice(2) : candidate;
    if (unweak === etag) return true;
  }
  return false;
}

function parseRange(header: string | string[] | undefined, size: number): RangeOutcome {
  if (typeof header !== "string") return { kind: "ignore" };
  const value = header.trim();
  if (!/^bytes=/i.test(value)) return { kind: "ignore" };
  const spec = value.slice(6).trim();
  if (spec.includes(",")) return { kind: "ignore" };
  const match = /^(\d*)-(\d*)$/.exec(spec);
  if (match === null) return { kind: "ignore" };
  const first = match[1] ?? "";
  const last = match[2] ?? "";
  if (first === "" && last === "") return { kind: "ignore" };
  if (size === 0) return { kind: "unsatisfiable" };

  const max = BigInt(size) - 1n;
  let start: bigint;
  let end: bigint;
  if (first === "") {
    const suffix = BigInt(last);
    if (suffix <= 0n) return { kind: "unsatisfiable" };
    start = suffix > BigInt(size) ? 0n : BigInt(size) - suffix;
    end = max;
  } else {
    start = BigInt(first);
    end = last === "" ? max : BigInt(last);
    if (end > max) end = max;
  }
  if (start > end || start > max) return { kind: "unsatisfiable" };
  return { kind: "valid", start: Number(start), end: Number(end) };
}

export async function sendRawFile(
  request: FastifyRequest,
  reply: FastifyReply,
  file: RawFile,
  options: RawFileOptions,
): Promise<void> {
  const { handle, name, size, mtimeMs } = file;
  const etag = etagFor(file);
  const headers: Record<string, string> = {
    "Content-Type": isInlineAllowed(name) ? mimeForName(name) : "application/octet-stream",
    "Accept-Ranges": "bytes",
    ETag: etag,
    "Last-Modified": new Date(mtimeMs).toUTCString(),
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Accel-Buffering": "no",
    "Content-Security-Policy": CSP_SANDBOX,
    "Content-Disposition": contentDisposition(options.disposition, name),
  };
  for (const [key, value] of Object.entries(headers)) reply.header(key, value);

  if (ifNoneMatch(request.headers["if-none-match"], etag)) {
    await closeQuietly(handle);
    reply.code(304).send();
    return;
  }

  const isRangeMethod = request.method === "GET" || request.method === "HEAD";
  const range: RangeOutcome = isRangeMethod
    ? parseRange(request.headers.range, size)
    : { kind: "ignore" };
  if (range.kind === "unsatisfiable") {
    await closeQuietly(handle);
    reply.header("Content-Range", `bytes */${size}`).code(416).send();
    return;
  }

  const start = range.kind === "valid" ? range.start : 0;
  const end = range.kind === "valid" ? range.end : size - 1;
  const length = end - start + 1;
  reply.header("Content-Length", String(length));
  if (range.kind === "valid") {
    reply.header("Content-Range", `bytes ${start}-${end}/${size}`);
  }
  reply.code(range.kind === "valid" ? 206 : 200);

  if (request.method === "HEAD" || length === 0) {
    await closeQuietly(handle);
    reply.send();
    return;
  }

  let stream: ReadStream;
  try {
    stream = handle.createReadStream({ start, end, autoClose: true });
  } catch (error) {
    await closeQuietly(handle);
    throw error;
  }
  stream.on("error", (error) => {
    request.log.error(error);
    reply.raw.destroy();
  });
  await reply.send(stream);
}

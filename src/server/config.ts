import { isIP } from "node:net";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyServerOptions } from "fastify";

export interface ServerConfig {
  port: number;
  clientDir: string;
  dataDir: string;
  workspaceDir: string;
  publicUrl: string | null;
  basePath: string;
  trustProxy: FastifyServerOptions["trustProxy"];
  adminPassword: string | null;
  maxUploadBytes: number | null;
}

const BASE_PATH_SEGMENT_RE = /^[A-Za-z0-9._~-]+$/;

const DEFAULT_DATA_DIR = "/data";
const DEFAULT_WORKSPACE_DIR = "/workspace";

export function parsePort(value: string | undefined): number {
  if (value === undefined || value === "") return 3000;
  if (!/^\d+$/.test(value)) {
    throw new Error(`Invalid PORT "${value}": expected an integer between 1 and 65535.`);
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT "${value}": expected an integer between 1 and 65535.`);
  }
  return port;
}

function parseDir(value: string | undefined, fallback: string): string {
  return resolve(value === undefined || value === "" ? fallback : value);
}

const PUBLIC_URL_ERROR = "Invalid STORED_PUBLIC_URL: ";
const PUBLIC_URL_FORMAT_ERROR = `${PUBLIC_URL_ERROR}expected an absolute http or https URL.`;
const PUBLIC_URL_BACKSLASH_ERROR = `${PUBLIC_URL_ERROR}backslashes are not allowed.`;
const PUBLIC_URL_PATH_ERROR = `${PUBLIC_URL_ERROR}path must be /-separated segments of letters, digits, ".", "_", "~" or "-" and cannot be /healthz.`;

export function parsePublicUrl(value: string | undefined): {
  publicUrl: string | null;
  basePath: string;
} {
  if (value === undefined || value === "") return { publicUrl: null, basePath: "" };
  // WHATWG URL treats "\" as "/" for http(s), while the raw path check below does not.
  if (value.includes("\\")) throw new Error(PUBLIC_URL_BACKSLASH_ERROR);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(PUBLIC_URL_FORMAT_ERROR);
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.hostname === "") {
    throw new Error(PUBLIC_URL_FORMAT_ERROR);
  }
  if (url.username !== "" || url.password !== "") {
    throw new Error(`${PUBLIC_URL_ERROR}credentials are not allowed.`);
  }
  if (url.search !== "" || url.hash !== "") {
    throw new Error(`${PUBLIC_URL_ERROR}a query string or fragment is not allowed.`);
  }
  // Validate the raw path: new URL() normalizes "." and ".." segments and encodes spaces.
  const afterAuthority = value.slice(value.indexOf("://") + 3);
  const path = (afterAuthority.replace(/^[^/?#]*/, "").split(/[?#]/, 1)[0] ?? "").replace(
    /\/+$/,
    "",
  );
  if (path === "") return { publicUrl: url.origin, basePath: "" };
  if (path === "/healthz") throw new Error(PUBLIC_URL_PATH_ERROR);
  const segments = path.slice(1).split("/");
  if (
    !segments.every(
      (segment) => BASE_PATH_SEGMENT_RE.test(segment) && segment !== "." && segment !== "..",
    )
  ) {
    throw new Error(PUBLIC_URL_PATH_ERROR);
  }
  return { publicUrl: url.origin + path, basePath: path };
}

function rejectTrustProxy(value: string): never {
  throw new Error(
    `Invalid STORED_TRUST_PROXY "${value}": expected a comma-separated list of IP addresses or CIDRs (e.g. 127.0.0.1,::1 or 172.18.0.0/16); hop counts are not supported.`,
  );
}

function parseTrustProxy(value: string | undefined): FastifyServerOptions["trustProxy"] {
  if (value === undefined || value === "") return false;
  const entries = value
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");
  if (entries.length === 0) rejectTrustProxy(value);
  for (const entry of entries) {
    const parts = entry.split("/");
    if (parts.length > 2) rejectTrustProxy(value);
    const [host, prefix] = parts;
    const version = isIP(host ?? "");
    if (version === 0) rejectTrustProxy(value);
    if (prefix !== undefined) {
      if (!/^\d+$/.test(prefix)) rejectTrustProxy(value);
      const bits = Number(prefix);
      if (!Number.isInteger(bits) || bits > (version === 4 ? 32 : 128)) rejectTrustProxy(value);
    }
  }
  return entries;
}

function parseMaxUploadBytes(value: string | undefined): number | null {
  if (value === undefined || value === "") return null;
  if (!/^\d+$/.test(value)) {
    throw new Error(`Invalid STORED_MAX_UPLOAD_BYTES "${value}": expected a positive integer.`);
  }
  const bytes = Number(value);
  if (!Number.isSafeInteger(bytes) || bytes <= 0) {
    throw new Error(`Invalid STORED_MAX_UPLOAD_BYTES "${value}": expected a positive integer.`);
  }
  return bytes;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const { publicUrl, basePath } = parsePublicUrl(env.STORED_PUBLIC_URL);
  return {
    port: parsePort(env.PORT),
    clientDir: resolve(fileURLToPath(new URL("../client", import.meta.url))),
    dataDir: parseDir(env.STORED_DATA_DIR, DEFAULT_DATA_DIR),
    workspaceDir: parseDir(env.STORED_WORKSPACE_DIR, DEFAULT_WORKSPACE_DIR),
    publicUrl,
    basePath,
    trustProxy: parseTrustProxy(env.STORED_TRUST_PROXY),
    adminPassword:
      env.STORED_ADMIN_PASSWORD === undefined || env.STORED_ADMIN_PASSWORD === ""
        ? null
        : env.STORED_ADMIN_PASSWORD,
    maxUploadBytes: parseMaxUploadBytes(env.STORED_MAX_UPLOAD_BYTES),
  };
}

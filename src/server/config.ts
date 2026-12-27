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
  trustProxy: FastifyServerOptions["trustProxy"];
  adminPassword: string | null;
  maxUploadBytes: number | null;
}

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

function parsePublicUrl(value: string | undefined): string | null {
  if (value === undefined || value === "") return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`Invalid STORED_PUBLIC_URL "${value}": expected an http: or https: URL.`);
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.hostname === "") {
    throw new Error(`Invalid STORED_PUBLIC_URL "${value}": expected an http: or https: URL.`);
  }
  return url.toString().replace(/\/+$/, "");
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
  return {
    port: parsePort(env.PORT),
    clientDir: resolve(fileURLToPath(new URL("../client", import.meta.url))),
    dataDir: parseDir(env.STORED_DATA_DIR, DEFAULT_DATA_DIR),
    workspaceDir: parseDir(env.STORED_WORKSPACE_DIR, DEFAULT_WORKSPACE_DIR),
    publicUrl: parsePublicUrl(env.STORED_PUBLIC_URL),
    trustProxy: parseTrustProxy(env.STORED_TRUST_PROXY),
    adminPassword:
      env.STORED_ADMIN_PASSWORD === undefined || env.STORED_ADMIN_PASSWORD === ""
        ? null
        : env.STORED_ADMIN_PASSWORD,
    maxUploadBytes: parseMaxUploadBytes(env.STORED_MAX_UPLOAD_BYTES),
  };
}

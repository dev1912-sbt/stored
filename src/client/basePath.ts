export interface RuntimeConfig {
  basePath: string;
  publicUrl: string | null;
}

const ROOT_CONFIG: RuntimeConfig = { basePath: "", publicUrl: null };
const BASE_PATH_RE = /^\/[A-Za-z0-9._~-]+(\/[A-Za-z0-9._~-]+)*$/;
const HTTP_URL_RE = /^https?:\/\//;

export function parseRuntimeConfig(text: string | null): RuntimeConfig {
  if (text === null) return ROOT_CONFIG;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return ROOT_CONFIG;
  }
  if (typeof parsed !== "object" || parsed === null) return ROOT_CONFIG;
  const record = parsed as Record<string, unknown>;
  const basePath = record.basePath;
  const publicUrl = record.publicUrl;
  if (
    typeof basePath !== "string" ||
    !(
      basePath === "" ||
      (BASE_PATH_RE.test(basePath) &&
        basePath
          .slice(1)
          .split("/")
          .every((segment) => segment !== "." && segment !== ".."))
    )
  ) {
    return ROOT_CONFIG;
  }
  if (publicUrl !== null && !(typeof publicUrl === "string" && HTTP_URL_RE.test(publicUrl))) {
    return ROOT_CONFIG;
  }
  return { basePath, publicUrl: publicUrl as string | null };
}

let cachedConfig: RuntimeConfig | null = null;

export function current(): RuntimeConfig {
  if (cachedConfig !== null) return cachedConfig;
  if (typeof document === "undefined") return ROOT_CONFIG;
  const element = document.getElementById("stored-config");
  cachedConfig = parseRuntimeConfig(
    element !== null && element.tagName.toLowerCase() === "script" ? element.textContent : null,
  );
  return cachedConfig;
}

/** Prefix an app-relative URL (e.g. "/files", "/api/events") with the runtime base path. */
export function withBase(path: string, basePath = current().basePath): string {
  if (basePath === "" || !path.startsWith("/")) return path;
  return basePath + path;
}

/** Strip the runtime base path from a browser pathname, boundary-aware. */
export function stripBase(pathname: string, basePath = current().basePath): string {
  if (basePath === "") return pathname;
  if (pathname === basePath || pathname === `${basePath}/`) return "/";
  if (pathname.startsWith(`${basePath}/`)) return pathname.slice(basePath.length);
  return pathname;
}

export function resolveAppUrl(config: RuntimeConfig, origin: string): string {
  return config.publicUrl ?? origin + config.basePath;
}

export function getAppUrl(): string {
  return resolveAppUrl(current(), typeof window === "undefined" ? "" : window.location.origin);
}

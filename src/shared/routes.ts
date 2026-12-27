export const ERROR_CODES = {
  badRequest: "bad_request",
  unauthorized: "unauthorized",
  passwordChangeRequired: "password_change_required",
  forbidden: "forbidden",
  notFound: "not_found",
  conflict: "conflict",
  payloadTooLarge: "payload_too_large",
  diskFull: "disk_full",
  rateLimited: "rate_limited",
  unsupportedMediaType: "unsupported_media_type",
  internal: "internal",
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export type AppRoute =
  | { name: "login" }
  | { name: "set-password" }
  | { name: "files"; segments: string[] }
  | { name: "settings" }
  | { name: "not-found" };

const NOT_FOUND: AppRoute = { name: "not-found" };

/** Parse a URL pathname (without query) into a client route. Pure: no I/O, no framework. */
export function parseAppPath(pathname: string): AppRoute {
  if (!pathname.startsWith("/") || pathname === "/") return NOT_FOUND;
  // Tolerate exactly one trailing slash; "//" still produces an empty segment and fails.
  const normalized = pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  if (!normalized.startsWith("/") || normalized === "/") return NOT_FOUND;

  const segments: string[] = [];
  for (const raw of normalized.slice(1).split("/")) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      return NOT_FOUND;
    }
    if (
      decoded === "" ||
      decoded === "." ||
      decoded === ".." ||
      decoded.includes("/") ||
      decoded.includes("\\") ||
      decoded.includes("\0")
    ) {
      return NOT_FOUND;
    }
    segments.push(decoded);
  }

  const [head, ...rest] = segments;
  switch (head) {
    case "login":
      return rest.length === 0 ? { name: "login" } : NOT_FOUND;
    case "set-password":
      return rest.length === 0 ? { name: "set-password" } : NOT_FOUND;
    case "settings":
      return rest.length === 0 ? { name: "settings" } : NOT_FOUND;
    case "files":
      return { name: "files", segments: rest };
    default:
      return NOT_FOUND;
  }
}

/** Build an app URL for a folder path; each name is one percent-encoded segment. */
export function buildFolderUrl(segments: readonly string[]): string {
  if (segments.length === 0) return "/files";
  return `/files/${segments.map((segment) => encodeURIComponent(segment)).join("/")}`;
}

function hasControlChars(value: string): boolean {
  for (const char of value) {
    const code = char.charCodeAt(0);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

/** Only allow an internal single-leading-slash path as a post-login redirect target. */
export function safeNext(next: string | null | undefined): string {
  if (
    !next?.startsWith("/") ||
    next.startsWith("//") ||
    next.includes("\\") ||
    hasControlChars(next)
  ) {
    return "/files";
  }
  return next;
}

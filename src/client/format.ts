const UNITS = ["KB", "MB", "GB", "TB", "PB"] as const;
const STEP = 1024;

/** Human-readable byte size: `0 B`, `1.2 KB`, `3.4 MB`, `1.1 GB` (base 1024, one decimal from KB up). */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < STEP) return `${Math.trunc(bytes)} B`;

  let value = bytes / STEP;
  let unit = 0;
  while (value >= STEP && unit < UNITS.length - 1) {
    value /= STEP;
    unit += 1;
  }
  return `${value.toFixed(1)} ${UNITS[unit]}`;
}

/** Short absolute date, e.g. `Dec 24, 2026`. Callers render `—` for null timestamps. */
export function formatModified(ms: number): string {
  if (!Number.isFinite(ms)) return "—";
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(ms));
}

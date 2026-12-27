export type ContentDisposition = "inline" | "attachment";

/** Raw file content route; `path` is workspace-relative with `/` separators. */
export function contentUrl(path: string, disposition: ContentDisposition): string {
  return `/api/files/content?path=${encodeURIComponent(path)}&disposition=${disposition}`;
}

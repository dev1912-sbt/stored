export const MIME_BY_EXT: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  m4v: "video/x-m4v",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  wav: "audio/wav",
  flac: "audio/flac",
  aac: "audio/aac",
  pdf: "application/pdf",
  txt: "text/plain; charset=utf-8",
  log: "text/plain; charset=utf-8",
  md: "text/plain; charset=utf-8",
  csv: "text/plain; charset=utf-8",
  json: "application/json",
};

export const INLINE_EXTS: readonly string[] = Object.keys(MIME_BY_EXT);
const INLINE_EXT_SET = new Set(INLINE_EXTS);

export type PreviewKind = "image" | "video" | "audio" | "pdf" | "text" | "none";

const PREVIEW_KIND_BY_EXT: Readonly<Record<string, PreviewKind>> = {
  png: "image",
  jpg: "image",
  jpeg: "image",
  gif: "image",
  webp: "image",
  avif: "image",
  mp4: "video",
  webm: "video",
  mov: "video",
  m4v: "video",
  mp3: "audio",
  m4a: "audio",
  ogg: "audio",
  wav: "audio",
  flac: "audio",
  aac: "audio",
  pdf: "pdf",
  txt: "text",
  log: "text",
  md: "text",
  csv: "text",
  json: "text",
};

/** Lowercased text after the last dot; dotfiles with no other dot have no extension. */
export function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) return "";
  return name.slice(dot + 1).toLowerCase();
}

export function mimeForName(name: string): string {
  const ext = extensionOf(name);
  return Object.hasOwn(MIME_BY_EXT, ext)
    ? (MIME_BY_EXT[ext] ?? "application/octet-stream")
    : "application/octet-stream";
}

export function isInlineAllowed(name: string): boolean {
  return INLINE_EXT_SET.has(extensionOf(name));
}

export function previewKindForName(name: string): PreviewKind {
  return PREVIEW_KIND_BY_EXT[extensionOf(name)] ?? "none";
}

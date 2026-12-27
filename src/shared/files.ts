export type FileKind = "file" | "dir" | "symlink" | "other";

export interface FileEntry {
  name: string;
  path: string;
  kind: FileKind;
  size: number | null;
  modifiedAt: number | null;
  share: { url: string } | null;
}

export interface FileListing {
  path: string;
  parent: string | null;
  entries: FileEntry[];
}

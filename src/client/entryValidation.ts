export function parentOf(path: string): string {
  const index = path.lastIndexOf("/");
  return index === -1 ? "" : path.slice(0, index);
}

export function baseName(path: string): string {
  const index = path.lastIndexOf("/");
  return index === -1 ? path : path.slice(index + 1);
}

/** End of the rename selection: file stem only, or the whole name for other kinds. */
export function renameSelectionEnd(
  name: string,
  kind: "file" | "dir" | "symlink" | "other",
): number {
  if (kind !== "file") return name.length;
  const dot = name.lastIndexOf(".");
  return dot > 0 && dot < name.length - 1 ? dot : name.length;
}

/** Client mirror of server validateEntryName so errors appear before the request. */
export function validateEntryName(name: string, opts: { atRoot: boolean }): string {
  if (name === "") throw new Error("Enter a name.");
  if (name === "." || name === "..") throw new Error("That name isn't allowed.");
  if (name.includes("/") || name.includes("\\")) {
    throw new Error("Names can't contain / or \\");
  }
  for (let i = 0; i < name.length; i += 1) {
    const code = name.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) throw new Error("That name isn't allowed.");
  }
  if (new TextEncoder().encode(name).length > 255) throw new Error("That name is too long.");
  if (opts.atRoot && name === ".stored") throw new Error("That name is reserved.");
  return name;
}

function isInside(parent: readonly string[], candidate: readonly string[]): boolean {
  return (
    candidate.length >= parent.length &&
    parent.every((segment, index) => candidate[index] === segment)
  );
}

/** Returns the disabled-hint message for an invalid move/copy destination, or null. */
export function destinationProblem(
  mode: "move" | "copy",
  sourcePath: string,
  sourceKind: "file" | "dir" | "symlink" | "other",
  destination: string,
): string | null {
  const src = sourcePath.split("/");
  const dest = destination === "" ? [] : destination.split("/");
  if (mode === "move" && destination === parentOf(sourcePath)) {
    return "This is where it already lives — open another folder.";
  }
  if (sourceKind === "dir" && isInside(src, dest)) {
    return `You can't ${mode} a folder into itself.`;
  }
  return null;
}

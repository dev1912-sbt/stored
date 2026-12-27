import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  ChevronsUpDown,
  Download,
  File,
  FileAudio,
  FileImage,
  FileQuestion,
  FileText,
  FileVideo,
  Folder,
  FolderOpen,
  FolderPlus,
  Link,
  Link2,
  type LucideIcon,
  Search,
  Share2,
} from "lucide-react";
import {
  type DragEvent,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { FileEntry, FileListing } from "../../shared/files";
import { extensionOf, type PreviewKind, previewKindForName } from "../../shared/media";
import { buildFolderUrl } from "../../shared/routes";
import { withBase } from "../basePath";
import { baseName, parentOf } from "../entryValidation";
import { contentUrl } from "../filesUrls";
import { formatBytes, formatModified } from "../format";
import { useFilesChanged } from "../jobs";
import { historyState, navigate } from "../router";
import { useUploads } from "../uploads";
import { useFolderData } from "../useFolderData";
import { DeleteDialog } from "./DeleteDialog";
import { MoveDialog } from "./MoveDialog";
import { NewFolderDialog } from "./NewFolderDialog";
import { PreviewModal } from "./PreviewModal";
import { RenameDialog } from "./RenameDialog";
import { type RowAction, RowMenu } from "./RowMenu";
import { ShareDialog } from "./ShareDialog";
import { AppShell } from "./shell";
import { UploadControl } from "./UploadControl";

type SortColumn = "name" | "size" | "modified";

type DialogState =
  | { kind: "new-folder" }
  | { kind: "rename"; entry: FileEntry }
  | { kind: "delete"; entry: FileEntry }
  | { kind: "move"; entry: FileEntry }
  | { kind: "copy"; entry: FileEntry };
interface Sort {
  column: SortColumn;
  direction: "asc" | "desc";
}

const PREVIEW_ICONS: Readonly<Record<PreviewKind, LucideIcon>> = {
  image: FileImage,
  video: FileVideo,
  audio: FileAudio,
  pdf: FileText,
  text: FileText,
  none: File,
};

function entryIcon(entry: FileEntry): { Icon: LucideIcon; boxClass: string } {
  if (entry.kind === "dir") return { Icon: Folder, boxClass: "bg-accent-soft text-accent" };
  if (entry.kind === "symlink") return { Icon: Link2, boxClass: "bg-muted text-subtle" };
  if (entry.kind === "other") return { Icon: FileQuestion, boxClass: "bg-muted text-subtle" };
  return { Icon: PREVIEW_ICONS[previewKindForName(entry.name)], boxClass: "bg-muted text-subtle" };
}

function compareEntries(a: FileEntry, b: FileEntry, sort: Sort): number {
  const aDir = a.kind === "dir" ? 0 : 1;
  const bDir = b.kind === "dir" ? 0 : 1;
  if (aDir !== bDir) return aDir - bDir;

  // Size/modified are not meaningful for directories; keep them in name order.
  const column = aDir === 0 && sort.column !== "name" ? "name" : sort.column;
  const direction = aDir === 0 && sort.column !== "name" ? "asc" : sort.direction;
  let primary = 0;
  if (column === "name") primary = a.name.localeCompare(b.name);
  else if (column === "size") primary = (a.size ?? -1) - (b.size ?? -1);
  else primary = (a.modifiedAt ?? -1) - (b.modifiedAt ?? -1);
  if (primary !== 0) return direction === "asc" ? primary : -primary;
  return a.name.localeCompare(b.name);
}

function Breadcrumbs({ segments }: { segments: readonly string[] }) {
  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5">
      <a
        href={withBase("/files")}
        aria-current={segments.length === 0 ? "page" : undefined}
        className="shrink-0 rounded-control px-1 py-0.5 text-[14px] text-subtle transition-colors duration-150 hover:text-ink"
      >
        Files
      </a>
      {segments.map((segment, index) => {
        const last = index === segments.length - 1;
        const href = buildFolderUrl(segments.slice(0, index + 1));
        return (
          <span key={href} className="flex min-w-0 items-center gap-1.5">
            <ChevronRight
              aria-hidden="true"
              className="h-4 w-4 shrink-0 text-subtle/70"
              strokeWidth={1.75}
            />
            {last ? (
              <span
                aria-current="page"
                title={segment}
                className="max-w-[180px] truncate text-[14px] font-medium text-ink"
              >
                {segment}
              </span>
            ) : (
              <a
                href={withBase(href)}
                title={segment}
                className="max-w-[180px] truncate rounded-control px-1 py-0.5 text-[14px] text-subtle transition-colors duration-150 hover:text-ink"
              >
                {segment}
              </a>
            )}
          </span>
        );
      })}
    </nav>
  );
}

function LoadingCard() {
  return (
    <div
      className="overflow-hidden rounded-card border border-border bg-surface shadow-quiet"
      role="status"
      aria-label="Loading folder"
    >
      <div className="flex h-12 items-center gap-4 border-b border-border px-4">
        <div className="h-3 w-24 animate-pulse rounded-pill bg-muted" />
        <div className="ml-auto h-3 w-16 animate-pulse rounded-pill bg-muted" />
        <div className="h-3 w-20 animate-pulse rounded-pill bg-muted" />
        <div className="w-[124px]" />
      </div>
      {[140, 162, 184, 206, 228].map((width) => (
        <div
          key={width}
          className="flex h-14 items-center gap-4 border-b border-border/60 px-4 last:border-b-0"
        >
          <div className="h-9 w-9 shrink-0 animate-pulse rounded-control bg-muted" />
          <div
            className="h-3.5 animate-pulse rounded-pill bg-muted"
            style={{ width: `${width}px` }}
          />
          <div className="ml-auto h-3 w-12 animate-pulse rounded-pill bg-muted" />
          <div className="h-3 w-20 animate-pulse rounded-pill bg-muted" />
          <div className="w-[124px]" />
        </div>
      ))}
    </div>
  );
}

function StatusCard({
  icon,
  title,
  detail,
  children,
}: {
  icon: LucideIcon;
  title: string;
  detail: string;
  children?: ReactNode;
}) {
  const Icon = icon;
  return (
    <div className="rounded-card border border-border bg-surface px-8 py-16 text-center shadow-quiet">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-pill bg-accent-soft text-accent">
        <Icon aria-hidden="true" className="h-6 w-6" strokeWidth={1.75} />
      </div>
      <h2 className="mt-6 text-[20px] font-semibold tracking-[-0.01em] text-ink">{title}</h2>
      <p className="mt-2 text-[14px] leading-6 text-subtle">{detail}</p>
      {children}
    </div>
  );
}

function hasDraggedFiles(event: DragEvent): boolean {
  const types = event.dataTransfer?.types;
  return types !== undefined && Array.from(types).includes("Files");
}

function FolderTable({
  listing,
  segments,
  filter,
  onClearFilter,
  sort,
  onSort,
  onShare,
  onAction,
  recentPaths,
}: {
  listing: FileListing;
  segments: readonly string[];
  filter: string;
  onClearFilter: () => void;
  sort: Sort;
  onSort: (column: SortColumn) => void;
  onShare: (entry: FileEntry) => void;
  onAction: (action: RowAction, entry: FileEntry) => void;
  recentPaths: Set<string>;
}) {
  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return listing.entries
      .filter((entry) => needle === "" || entry.name.toLowerCase().includes(needle))
      .sort((a, b) => compareEntries(a, b, sort));
  }, [listing.entries, filter, sort]);

  const ariaSortFor = (column: SortColumn): "ascending" | "descending" | "none" =>
    sort.column !== column ? "none" : sort.direction === "asc" ? "ascending" : "descending";

  const headerButton = (column: SortColumn, label: string, className: string) => {
    const active = sort.column === column;
    const SortIcon = active ? (sort.direction === "asc" ? ArrowUp : ArrowDown) : ChevronsUpDown;
    return (
      <th
        scope="col"
        aria-sort={ariaSortFor(column)}
        className={`h-12 px-4 text-left text-[13px] font-medium text-subtle ${className}`}
      >
        <button
          type="button"
          onClick={() => onSort(column)}
          className={`inline-flex items-center gap-1.5 rounded-control transition-colors duration-150 hover:text-ink ${
            className.includes("text-right") ? "flex-row-reverse" : ""
          }`}
        >
          {label}
          <SortIcon
            aria-hidden="true"
            className={`h-3.5 w-3.5 ${active ? "text-accent" : "text-subtle/60"}`}
            strokeWidth={1.75}
          />
        </button>
      </th>
    );
  };

  const onFileClick = (event: MouseEvent<HTMLAnchorElement>, url: string) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    navigate(url, { state: { fromFolder: true } });
  };

  return (
    <div className="overflow-hidden rounded-card border border-border bg-surface shadow-quiet">
      <table className="w-full table-fixed border-collapse">
        <thead>
          <tr className="border-b border-border">
            {headerButton("name", "Name", "w-auto")}
            {headerButton("size", "Size", "w-[112px] text-right")}
            {headerButton("modified", "Modified", "w-[160px]")}
            <th scope="col" className="w-[124px] px-2" aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {visible.length === 0 && filter.trim() !== "" ? (
            <tr>
              <td colSpan={4} className="px-4 py-14 text-center">
                <p className="text-[14px] text-subtle">
                  No items match &ldquo;{filter.trim()}&rdquo;
                </p>
                <button
                  type="button"
                  onClick={onClearFilter}
                  className="mt-4 h-9 rounded-control border border-border px-4 text-[13px] font-medium text-ink transition-colors duration-150 hover:bg-muted"
                >
                  Clear filter
                </button>
              </td>
            </tr>
          ) : (
            visible.map((entry) => {
              const { Icon, boxClass } = entryIcon(entry);
              const href = buildFolderUrl([...segments, entry.name]);
              const size = entry.kind === "file" ? formatBytes(entry.size ?? 0) : "—";
              return (
                <tr
                  key={entry.path}
                  className={`group h-14 border-b border-border/60 transition-colors duration-150 last:border-b-0 hover:bg-muted/60 ${
                    recentPaths.has(entry.path) ? "bg-accent-soft/60" : ""
                  }`}
                >
                  <td className="px-4">
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        aria-hidden="true"
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-control ${boxClass}`}
                      >
                        <Icon className="h-[18px] w-[18px]" strokeWidth={1.75} />
                      </span>
                      <a
                        href={withBase(href)}
                        title={entry.name}
                        onClick={
                          entry.kind === "file" ? (event) => onFileClick(event, href) : undefined
                        }
                        className="min-w-0 truncate rounded-control text-[15px] font-medium text-ink transition-colors duration-150 hover:text-accent"
                      >
                        {entry.name}
                      </a>
                      {entry.share !== null && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-pill bg-accent-soft px-2.5 py-0.5 text-[12px] font-medium text-accent">
                          <Link aria-hidden="true" className="h-3 w-3" strokeWidth={1.75} />
                          Shared
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 text-right text-[13px] tabular-nums text-subtle">{size}</td>
                  <td className="px-4 text-[13px] text-subtle">
                    {entry.modifiedAt === null ? "—" : formatModified(entry.modifiedAt)}
                  </td>
                  <td className="px-2 text-right">
                    <div className="flex items-center justify-end gap-1">
                      {entry.kind === "file" && (
                        <>
                          <button
                            type="button"
                            onClick={() => onShare(entry)}
                            aria-label={`Share ${entry.name}`}
                            title="Share"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-control text-subtle opacity-0 transition-colors duration-150 hover:bg-surface hover:text-ink focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100"
                          >
                            <Share2
                              aria-hidden="true"
                              className="h-[18px] w-[18px]"
                              strokeWidth={1.75}
                            />
                          </button>
                          <a
                            href={contentUrl(entry.path, "attachment")}
                            download
                            aria-label={`Download ${entry.name}`}
                            title="Download"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-control text-subtle opacity-0 transition-colors duration-150 hover:bg-surface hover:text-ink focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100"
                          >
                            <Download
                              aria-hidden="true"
                              className="h-[18px] w-[18px]"
                              strokeWidth={1.75}
                            />
                          </a>
                        </>
                      )}
                      <RowMenu entry={entry} onAction={onAction} />
                    </div>
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
      {visible.length === 0 && filter.trim() === "" && (
        <StatusCard
          icon={FolderOpen}
          title="This folder is empty"
          detail="Files and folders added here will appear in this list."
        />
      )}
    </div>
  );
}

export function Browser({
  segments,
  onSignedOut,
}: {
  segments: string[];
  onSignedOut: () => void;
}) {
  const { data, reload, refresh, setShare } = useFolderData(segments);
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState<Sort>({ column: "name", direction: "asc" });
  const [sharing, setSharing] = useState<FileEntry | null>(null);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const { uploadFiles, openPanel, recentPaths } = useUploads();
  const dragDepth = useRef(0);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const pathKey = segments.join("/");

  useEffect(() => {
    void pathKey; // reset ephemeral UI state when navigating
    setFilter("");
    setSharing(null);
    setDialog(null);
  }, [pathKey]);

  useEffect(() => {
    const original = document.title;
    return () => {
      document.title = original;
    };
  }, []);

  const title = segments.length === 0 ? "Files" : (segments[segments.length - 1] ?? "Files");
  useEffect(() => {
    document.title = `${title} · stored`;
  }, [title]);

  const listing =
    data.mode === "folder" ? data.listing : data.mode === "file" ? data.parentListing : null;
  const listingSegments = data.mode === "file" ? data.parentSegments : segments;
  const filterVisible = data.mode === "folder" || data.mode === "file";

  useEffect(() => {
    if (sharing === null || listing === null) return;
    if (!listing.entries.some((entry) => entry.path === sharing.path)) setSharing(null);
  }, [listing, sharing]);

  useEffect(() => {
    if (dialog === null || dialog.kind === "new-folder" || listing === null) return;
    if (!listing.entries.some((entry) => entry.path === dialog.entry.path)) setDialog(null);
  }, [listing, dialog]);

  const listingPath = listing?.path ?? "";
  useFilesChanged((event) => {
    if ("refresh" in event || event.path === listingPath || event.path === parentOf(listingPath)) {
      void refresh();
    }
  });

  useEffect(() => {
    if (listing !== null) return;
    dragDepth.current = 0;
    setDraggingFiles(false);
  }, [listing]);

  const onDragEnter = (event: DragEvent<HTMLDivElement>) => {
    if (listing === null || !hasDraggedFiles(event)) return;
    event.preventDefault();
    dragDepth.current += 1;
    setDraggingFiles(true);
  };
  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (listing === null || !hasDraggedFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  };
  const onDragLeave = () => {
    if (dragDepth.current === 0) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDraggingFiles(false);
  };
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    dragDepth.current = 0;
    setDraggingFiles(false);
    if (listing === null || !hasDraggedFiles(event)) return;
    event.preventDefault();
    const chosen = Array.from(event.dataTransfer.files);
    if (chosen.length === 0) return;
    uploadFiles(chosen, listingPath);
    openPanel();
  };

  const closePreview = () => {
    if (data.mode !== "file") return;
    const state = historyState();
    if (
      typeof state === "object" &&
      state !== null &&
      "fromFolder" in state &&
      state.fromFolder === true
    ) {
      window.history.back();
    } else {
      navigate(buildFolderUrl(data.parentSegments), { replace: true });
    }
  };

  return (
    <AppShell
      title="Files"
      onSignedOut={onSignedOut}
      headerActions={<UploadControl targetPath={listingPath} disabled={listing === null} />}
    >
      <section
        aria-label="File drop zone"
        className="relative"
        onDragEnter={onDragEnter}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Breadcrumbs segments={segments} />
          <div className="flex flex-wrap items-center gap-3">
            {data.mode === "folder" && (
              <button
                type="button"
                onClick={() => setDialog({ kind: "new-folder" })}
                className="inline-flex h-10 items-center gap-2 rounded-control border border-border bg-surface px-4 text-[14px] font-medium text-ink transition-colors duration-150 hover:bg-muted"
              >
                <FolderPlus
                  aria-hidden="true"
                  className="h-[18px] w-[18px] text-subtle"
                  strokeWidth={1.75}
                />
                New folder
              </button>
            )}
            {filterVisible && (
              <div className="relative w-[240px] shrink-0">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle"
                  strokeWidth={1.75}
                />
                <input
                  type="text"
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                  aria-label="Filter this folder"
                  placeholder="Filter this folder"
                  className="h-10 w-full rounded-control border border-border bg-surface pl-9 pr-3 text-[14px] text-ink placeholder:text-subtle transition-colors duration-150 hover:border-subtle/50 focus:border-accent focus:outline-none"
                />
              </div>
            )}
          </div>
        </div>

        <div className="mt-6">
          {data.mode === "loading" && <LoadingCard />}
          {data.mode === "error" && (
            <StatusCard icon={FileQuestion} title="Couldn't load this folder" detail={data.message}>
              <button
                type="button"
                onClick={reload}
                className="mt-6 h-10 rounded-control bg-accent px-5 text-[14px] font-medium text-surface transition-opacity duration-150 hover:opacity-90"
              >
                Retry
              </button>
            </StatusCard>
          )}
          {data.mode === "not-found" && (
            <StatusCard
              icon={FileQuestion}
              title={
                extensionOf(segments[segments.length - 1] ?? "") === ""
                  ? "This folder doesn't exist."
                  : "This item doesn't exist."
              }
              detail="It may have been moved, renamed or removed."
            >
              <div className="mt-6 flex items-center justify-center gap-3">
                {segments.length > 1 && (
                  <a
                    href={withBase(buildFolderUrl(segments.slice(0, -1)))}
                    className="inline-flex h-10 items-center rounded-control border border-border px-4 text-[14px] font-medium text-ink transition-colors duration-150 hover:bg-muted"
                  >
                    Go to parent folder
                  </a>
                )}
                <a
                  href={withBase("/files")}
                  className="inline-flex h-10 items-center rounded-control bg-accent px-5 text-[14px] font-medium text-surface transition-opacity duration-150 hover:opacity-90"
                >
                  Go to Files
                </a>
              </div>
            </StatusCard>
          )}
          {listing !== null && (
            <FolderTable
              key={listing.path}
              listing={listing}
              segments={listingSegments}
              filter={filter}
              onClearFilter={() => setFilter("")}
              sort={sort}
              onSort={(column) =>
                setSort((current) =>
                  current.column === column
                    ? { column, direction: current.direction === "asc" ? "desc" : "asc" }
                    : { column, direction: "asc" },
                )
              }
              onShare={setSharing}
              onAction={(action, entry) => setDialog({ kind: action, entry })}
              recentPaths={recentPaths}
            />
          )}
        </div>
        {draggingFiles && listing !== null && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center rounded-card border-2 border-dashed border-accent bg-accent-soft/80"
          >
            <span className="rounded-pill bg-surface px-5 py-2.5 text-[14px] font-medium text-accent shadow-quiet">
              Drop to upload to this folder
            </span>
          </div>
        )}
      </section>

      {data.mode === "file" && (
        <PreviewModal
          entry={data.entry}
          parentSegments={data.parentSegments}
          onClose={closePreview}
        />
      )}
      {sharing !== null && (
        <ShareDialog
          key={sharing.path}
          entry={sharing}
          onShareChange={setShare}
          onClose={() => setSharing(null)}
        />
      )}
      {dialog?.kind === "new-folder" && (
        <NewFolderDialog
          parentPath={listingPath}
          onCreated={() => {
            setDialog(null);
            void refresh();
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "rename" && (
        <RenameDialog
          key={dialog.entry.path}
          entry={dialog.entry}
          onRenamed={(renamed) => {
            const wasPreviewed = data.mode === "file" && data.entry.path === dialog.entry.path;
            setDialog(null);
            if (wasPreviewed) {
              navigate(buildFolderUrl([...data.parentSegments, baseName(renamed.path)]), {
                replace: true,
              });
            } else {
              void refresh();
            }
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "delete" && (
        <DeleteDialog
          key={dialog.entry.path}
          entry={dialog.entry}
          onDeleted={() => {
            setDialog(null);
            void refresh();
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {(dialog?.kind === "move" || dialog?.kind === "copy") && (
        <MoveDialog
          key={`${dialog.kind}:${dialog.entry.path}`}
          mode={dialog.kind}
          entry={dialog.entry}
          initialPath={listingPath}
          onSubmitted={() => {
            setDialog(null);
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </AppShell>
  );
}

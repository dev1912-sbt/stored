import { AlertCircle, ChevronRight, Folder, Loader2, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { FileEntry, FileListing } from "../../shared/files";
import { ApiError, apiFetch } from "../api";
import { destinationProblem } from "../entryValidation";
import { startJob } from "../filesApi";
import { Dialog } from "../ui/Dialog";

export function MoveDialog({
  mode,
  entry,
  initialPath,
  onSubmitted,
  onClose,
}: {
  mode: "move" | "copy";
  entry: FileEntry;
  initialPath: string;
  onSubmitted: () => void;
  onClose: () => void;
}) {
  const [current, setCurrent] = useState(initialPath);
  const [listing, setListing] = useState<FileListing | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    void attempt; // re-run on Retry
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    const load = async () => {
      try {
        const data = await apiFetch<FileListing>(`/api/files?path=${encodeURIComponent(current)}`);
        if (cancelled) return;
        setListing(data);
        setLoading(false);
      } catch (cause) {
        if (cancelled) return;
        setListing(null);
        setLoadError(
          cause instanceof ApiError ? cause.message : "Couldn't load folders. Try again.",
        );
        setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [current, attempt]);

  const segments = current === "" ? [] : current.split("/");
  const problem = destinationProblem(mode, entry.path, entry.kind, current);
  const dirs = listing?.entries.filter((item) => item.kind === "dir") ?? [];

  const onConfirm = async () => {
    if (pending || loading || loadError !== null || problem !== null) return;
    setActionError(null);
    setPending(true);
    try {
      await startJob(mode, entry.path, current);
      onSubmitted();
    } catch (cause) {
      setActionError(
        cause instanceof ApiError ? cause.message : `Couldn't ${mode} this item. Try again.`,
      );
      setPending(false);
    }
  };

  return (
    <Dialog labelledBy="move-dialog-title" onClose={onClose} widthClass="w-[min(480px,94vw)]">
      <div className="flex items-center gap-3 border-b border-border px-6 py-4">
        <h2
          id="move-dialog-title"
          title={entry.name}
          className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink"
        >
          {mode === "move" ? "Move" : "Copy"} &ldquo;{entry.name}&rdquo;
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={`Close ${mode} dialog`}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control text-subtle transition-colors duration-150 hover:bg-muted hover:text-ink"
        >
          <X aria-hidden="true" className="h-[18px] w-[18px]" strokeWidth={1.75} />
        </button>
      </div>

      <div className="px-6 py-5">
        <p className="text-[14px] font-medium text-ink">Choose a destination folder</p>
        <nav
          aria-label="Destination breadcrumb"
          className="mt-3 flex flex-wrap items-center gap-1 rounded-control border border-border bg-canvas px-3 py-2"
        >
          <button
            type="button"
            onClick={() => setCurrent("")}
            aria-current={current === "" ? "page" : undefined}
            className={`rounded-control px-1.5 py-0.5 text-[13px] transition-colors duration-150 hover:text-ink ${
              current === "" ? "font-medium text-ink" : "text-subtle"
            }`}
          >
            Files
          </button>
          {segments.map((segment, index) => {
            const last = index === segments.length - 1;
            const target = segments.slice(0, index + 1).join("/");
            return (
              <span key={target} className="flex min-w-0 items-center gap-1">
                <ChevronRight
                  aria-hidden="true"
                  className="h-3.5 w-3.5 shrink-0 text-subtle/70"
                  strokeWidth={1.75}
                />
                {last ? (
                  <span
                    aria-current="page"
                    title={segment}
                    className="max-w-[140px] truncate px-1 py-0.5 text-[13px] font-medium text-ink"
                  >
                    {segment}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setCurrent(target)}
                    title={segment}
                    className="max-w-[140px] truncate rounded-control px-1 py-0.5 text-[13px] text-subtle transition-colors duration-150 hover:text-ink"
                  >
                    {segment}
                  </button>
                )}
              </span>
            );
          })}
        </nav>

        <div className="mt-3 h-[220px] overflow-y-auto rounded-control border border-border bg-surface">
          {loading && (
            <div className="flex items-center gap-2 px-4 py-6 text-[13px] text-subtle">
              <Loader2 aria-hidden="true" className="spinner h-4 w-4" strokeWidth={1.75} />
              Loading folders…
            </div>
          )}
          {!loading && loadError !== null && (
            <div className="px-4 py-6">
              <p className="flex items-start gap-2 text-[13px] leading-5 text-danger">
                <AlertCircle
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0"
                  strokeWidth={1.75}
                />
                {loadError}
              </p>
              <button
                type="button"
                onClick={() => setAttempt((value) => value + 1)}
                className="mt-3 h-9 rounded-control border border-border px-4 text-[13px] font-medium text-ink transition-colors duration-150 hover:bg-muted"
              >
                Retry
              </button>
            </div>
          )}
          {!loading && loadError === null && dirs.length === 0 && (
            <p className="px-4 py-8 text-center text-[13px] text-subtle">
              No folders here. You can still use this folder as the destination.
            </p>
          )}
          {!loading &&
            loadError === null &&
            dirs.map((dir) => (
              <button
                key={dir.path}
                type="button"
                onClick={() => {
                  setCurrent(dir.path);
                  setActionError(null);
                }}
                title={dir.name}
                className="flex h-11 w-full items-center gap-3 border-b border-border/60 px-4 text-left text-[14px] text-ink transition-colors duration-150 last:border-b-0 hover:bg-muted"
              >
                <Folder
                  aria-hidden="true"
                  className="h-[18px] w-[18px] shrink-0 text-accent"
                  strokeWidth={1.75}
                />
                <span className="min-w-0 truncate">{dir.name}</span>
              </button>
            ))}
        </div>

        {actionError !== null && (
          <p role="alert" className="mt-3 flex items-start gap-2 text-[13px] leading-5 text-danger">
            <AlertCircle
              aria-hidden="true"
              className="mt-0.5 h-4 w-4 shrink-0"
              strokeWidth={1.75}
            />
            {actionError}
          </p>
        )}
      </div>

      <div className="border-t border-border px-6 py-4">
        {problem !== null && <p className="mb-3 text-[13px] leading-5 text-subtle">{problem}</p>}
        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="h-10 rounded-control border border-border px-4 text-[14px] font-medium text-ink transition-colors duration-150 hover:bg-muted disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void onConfirm()}
            disabled={pending || loading || loadError !== null || problem !== null}
            aria-busy={pending}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-control bg-accent px-5 text-[14px] font-medium text-surface transition-opacity duration-150 hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55"
          >
            {pending && (
              <Loader2 aria-hidden="true" className="spinner h-4 w-4" strokeWidth={1.75} />
            )}
            {mode === "move"
              ? pending
                ? "Moving…"
                : "Move here"
              : pending
                ? "Copying…"
                : "Copy here"}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

import { AlertCircle, CheckCircle2, ChevronDown, ChevronUp, File, Upload, X } from "lucide-react";
import { useCallback, useEffect, useRef } from "react";
import { formatBytes } from "../format";
import { uploadPercent } from "../uploadQueue";
import { useUploads } from "../uploads";

export function UploadControl({
  targetPath,
  disabled = false,
}: {
  targetPath: string;
  disabled?: boolean;
}) {
  const {
    items,
    activeCount,
    uploadFiles,
    cancel,
    retry,
    dismiss,
    clearFinished,
    panelOpen,
    openPanel,
    closePanel,
  } = useUploads();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const close = useCallback(
    (restoreFocus: boolean) => {
      closePanel();
      if (restoreFocus) triggerRef.current?.focus();
    },
    [closePanel],
  );

  useEffect(() => {
    if (!panelOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        close(true);
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Node &&
        !panelRef.current?.contains(target) &&
        !triggerRef.current?.contains(target)
      ) {
        close(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [panelOpen, close]);

  const onPickerChange = () => {
    const input = inputRef.current;
    if (input === null) return;
    const chosen = Array.from(input.files ?? []);
    input.value = "";
    if (chosen.length === 0) return;
    uploadFiles(chosen, targetPath);
    openPanel();
  };

  const finishedCount = items.filter(
    (item) => item.state === "done" || item.state === "failed",
  ).length;

  return (
    <div className="relative inline-flex">
      <input
        ref={inputRef}
        type="file"
        multiple
        tabIndex={-1}
        aria-hidden="true"
        className="hidden"
        onChange={onPickerChange}
      />
      <button
        type="button"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
        aria-label="Upload"
        className="inline-flex h-10 items-center gap-2 rounded-l-control bg-accent px-4 text-[14px] font-medium text-surface transition-opacity duration-150 hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Upload aria-hidden="true" className="h-[18px] w-[18px]" strokeWidth={1.75} />
        Upload
      </button>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => (panelOpen ? closePanel() : openPanel())}
        aria-label={activeCount > 0 ? `Uploads, ${activeCount} in progress` : "Uploads"}
        aria-expanded={panelOpen}
        aria-haspopup="true"
        aria-controls="uploads-panel"
        className="inline-flex h-10 items-center gap-1.5 rounded-r-control border-l border-surface/20 bg-accent px-2.5 text-[14px] font-medium text-surface transition-opacity duration-150 hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {panelOpen ? (
          <ChevronUp aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
        ) : (
          <ChevronDown aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
        )}
        {activeCount > 0 && (
          <span className="flex h-[18px] min-w-[18px] items-center justify-center rounded-pill bg-surface/20 px-1 text-[11px] font-semibold text-surface">
            {activeCount}
          </span>
        )}
      </button>

      {panelOpen && (
        <section
          ref={panelRef}
          id="uploads-panel"
          aria-label="Uploads"
          className="absolute right-0 z-40 mt-2 max-h-[420px] w-[360px] overflow-y-auto rounded-card border border-border bg-surface shadow-quiet"
        >
          <div className="flex h-11 items-center justify-between border-b border-border px-4">
            <h2 className="text-[14px] font-semibold text-ink">Uploads</h2>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="rounded-control px-2 py-1 text-[12px] font-medium text-accent transition-colors duration-150 hover:bg-accent-soft"
            >
              Choose files
            </button>
          </div>
          {items.length === 0 && (
            <p className="px-4 py-10 text-center text-[14px] text-subtle">
              Choose files or drop them here to upload.
            </p>
          )}
          {items.map((item) => {
            const active = item.state === "queued" || item.state === "uploading";
            const pct = uploadPercent(item);
            return (
              <div key={item.id} className="border-b border-border/60 px-4 py-3 last:border-b-0">
                <div className="flex items-center gap-2.5">
                  <File
                    aria-hidden="true"
                    className="h-[18px] w-[18px] shrink-0 text-subtle"
                    strokeWidth={1.75}
                  />
                  <span
                    className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink"
                    title={item.name}
                  >
                    {item.name}
                  </span>
                  {active && (
                    <button
                      type="button"
                      onClick={() => cancel(item.id)}
                      className="shrink-0 rounded-control px-1.5 py-0.5 text-[12px] font-medium text-subtle transition-colors duration-150 hover:bg-muted hover:text-ink"
                    >
                      Cancel
                    </button>
                  )}
                  {item.state === "failed" && (
                    <button
                      type="button"
                      onClick={() => dismiss(item.id)}
                      aria-label={`Dismiss ${item.name}`}
                      className="rounded-control p-1 text-subtle transition-colors duration-150 hover:bg-muted hover:text-ink"
                    >
                      <X aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
                    </button>
                  )}
                </div>
                {item.state === "uploading" && (
                  <>
                    <div
                      role="progressbar"
                      aria-valuenow={pct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={`Uploading ${item.name}`}
                      className="mt-2 h-1.5 w-full overflow-hidden rounded-pill bg-muted"
                    >
                      <div
                        className="h-full rounded-pill bg-accent transition-[width] duration-150"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <p className="mt-1.5 text-[12px] tabular-nums text-subtle">
                      {pct}% · {formatBytes(item.loaded)} / {formatBytes(item.size)}
                    </p>
                  </>
                )}
                {item.state === "queued" && (
                  <p className="mt-0.5 text-[12px] text-subtle">Waiting…</p>
                )}
                {item.state === "failed" && (
                  <div className="mt-1 flex items-start gap-2">
                    <AlertCircle
                      aria-hidden="true"
                      className="mt-0.5 h-4 w-4 shrink-0 text-danger"
                      strokeWidth={1.75}
                    />
                    <p className="min-w-0 flex-1 break-words text-[12px] leading-4 text-danger">
                      {item.error ?? "Upload failed."}
                    </p>
                    <button
                      type="button"
                      onClick={() => retry(item.id)}
                      className="shrink-0 rounded-control px-1.5 py-0.5 text-[12px] font-medium text-accent transition-colors duration-150 hover:bg-accent-soft"
                    >
                      Retry
                    </button>
                  </div>
                )}
                {item.state === "done" && (
                  <p className="mt-0.5 flex items-center gap-1.5 text-[12px] text-success">
                    <CheckCircle2
                      aria-hidden="true"
                      className="h-4 w-4 shrink-0"
                      strokeWidth={1.75}
                    />
                    <span className="min-w-0 truncate" title={item.finalName ?? item.name}>
                      Uploaded as {item.finalName ?? item.name}
                    </span>
                  </p>
                )}
              </div>
            );
          })}
          {finishedCount > 0 && (
            <div className="flex justify-end border-t border-border px-4 py-2">
              <button
                type="button"
                onClick={clearFinished}
                className="rounded-control px-2 py-1 text-[12px] font-medium text-subtle transition-colors duration-150 hover:bg-muted hover:text-ink"
              >
                Clear
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

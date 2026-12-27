import { AlertCircle, Loader2, Trash2, X } from "lucide-react";
import { useState } from "react";
import type { FileEntry } from "../../shared/files";
import { ApiError } from "../api";
import { startDelete } from "../filesApi";
import { Dialog } from "../ui/Dialog";

export function DeleteDialog({
  entry,
  onDeleted,
  onClose,
}: {
  entry: FileEntry;
  onDeleted: () => void;
  onClose: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onConfirm = async () => {
    if (pending) return;
    setError(null);
    setPending(true);
    try {
      await startDelete(entry.path);
      onDeleted();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Couldn't delete this item. Try again.");
      setPending(false);
    }
  };

  return (
    <Dialog labelledBy="delete-dialog-title" onClose={onClose} widthClass="w-[min(440px,94vw)]">
      <div className="flex items-center gap-3 border-b border-border px-6 py-4">
        <h2
          id="delete-dialog-title"
          title={entry.name}
          className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink"
        >
          Delete &ldquo;{entry.name}&rdquo;?
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close delete dialog"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control text-subtle transition-colors duration-150 hover:bg-muted hover:text-ink"
        >
          <X aria-hidden="true" className="h-[18px] w-[18px]" strokeWidth={1.75} />
        </button>
      </div>

      <div className="px-6 py-6">
        <p className="text-[14px] leading-6 text-ink">
          {entry.kind === "dir"
            ? "Everything inside this folder will be deleted too."
            : "This file will be removed from your workspace."}
        </p>
        <p className="mt-2 text-[14px] leading-6 text-subtle">This cannot be undone.</p>
        {error !== null && (
          <p role="alert" className="mt-4 flex items-start gap-2 text-[13px] leading-5 text-danger">
            <AlertCircle
              aria-hidden="true"
              className="mt-0.5 h-4 w-4 shrink-0"
              strokeWidth={1.75}
            />
            {error}
          </p>
        )}
      </div>

      <div className="flex items-center justify-end gap-3 border-t border-border px-6 py-4">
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
          disabled={pending}
          aria-busy={pending}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-control bg-danger px-5 text-[14px] font-medium text-surface transition-opacity duration-150 hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55"
        >
          {pending ? (
            <Loader2 aria-hidden="true" className="spinner h-4 w-4" strokeWidth={1.75} />
          ) : (
            <Trash2 aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
          )}
          {pending ? "Deleting…" : "Delete"}
        </button>
      </div>
    </Dialog>
  );
}

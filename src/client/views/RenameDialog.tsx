import { AlertCircle, Loader2, X } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import type { FileEntry } from "../../shared/files";
import { ApiError } from "../api";
import { parentOf, renameSelectionEnd, validateEntryName } from "../entryValidation";
import { renameEntry } from "../filesApi";
import { Dialog } from "../ui/Dialog";

export function RenameDialog({
  entry,
  onRenamed,
  onClose,
}: {
  entry: FileEntry;
  onRenamed: (updated: FileEntry) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(entry.name);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(0, renameSelectionEnd(entry.name, entry.kind));
    }, 0);
    return () => clearTimeout(timer);
  }, [entry.name, entry.kind]);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    if (name === entry.name) {
      onClose();
      return;
    }
    setError(null);
    let valid: string;
    try {
      valid = validateEntryName(name, { atRoot: parentOf(entry.path) === "" });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That name isn't allowed.");
      inputRef.current?.focus();
      return;
    }
    setPending(true);
    try {
      const { entry: updated } = await renameEntry(entry.path, valid);
      onRenamed(updated);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Couldn't rename this item. Try again.");
      setPending(false);
    }
  };

  return (
    <Dialog labelledBy="rename-dialog-title" onClose={onClose} widthClass="w-[min(440px,94vw)]">
      <div className="flex items-center gap-3 border-b border-border px-6 py-4">
        <h2
          id="rename-dialog-title"
          title={entry.name}
          className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink"
        >
          Rename &ldquo;{entry.name}&rdquo;
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close rename dialog"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control text-subtle transition-colors duration-150 hover:bg-muted hover:text-ink"
        >
          <X aria-hidden="true" className="h-[18px] w-[18px]" strokeWidth={1.75} />
        </button>
      </div>

      <form onSubmit={(event) => void onSubmit(event)} aria-busy={pending}>
        <div className="px-6 py-6">
          <label htmlFor="rename-name" className="block text-[14px] font-medium text-ink">
            New name
          </label>
          <input
            ref={inputRef}
            id="rename-name"
            type="text"
            value={name}
            disabled={pending}
            onChange={(event) => {
              setName(event.target.value);
              setError(null);
            }}
            onFocus={(event) =>
              event.currentTarget.setSelectionRange(0, renameSelectionEnd(name, entry.kind))
            }
            aria-invalid={error !== null}
            aria-describedby={error !== null ? "rename-error" : undefined}
            className={`mt-2 h-11 w-full rounded-control border border-border bg-surface px-4 text-[14px] text-ink transition-colors duration-150 hover:border-subtle/50 focus:border-accent focus:outline-none ${
              error !== null ? "border-danger focus:border-danger" : ""
            }`}
          />
          {error !== null && (
            <p
              id="rename-error"
              role="alert"
              className="mt-3 flex items-start gap-2 text-[13px] leading-5 text-danger"
            >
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
            type="submit"
            disabled={pending}
            aria-busy={pending}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-control bg-accent px-5 text-[14px] font-medium text-surface transition-opacity duration-150 hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55"
          >
            {pending && (
              <Loader2 aria-hidden="true" className="spinner h-4 w-4" strokeWidth={1.75} />
            )}
            {pending ? "Renaming…" : "Rename"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

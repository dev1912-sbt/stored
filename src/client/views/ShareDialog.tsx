import { AlertCircle, Copy, Loader2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { FileEntry } from "../../shared/files";
import { ApiError } from "../api";
import { copyText, createShare, removeShare } from "../shares";
import { Dialog } from "../ui/Dialog";
import { useToast } from "../ui/Toast";

type State =
  { status: "creating" } | { status: "error"; message: string } | { status: "ready"; url: string };

export function ShareDialog({
  entry,
  onShareChange,
  onClose,
}: {
  entry: FileEntry;
  onShareChange: (path: string, share: { url: string } | null) => void;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [state, setState] = useState<State>({ status: "creating" });
  const [attempt, setAttempt] = useState(0);
  const [removing, setRemoving] = useState(false);
  const wasShared = useRef(entry.share !== null);
  const onShareChangeRef = useRef(onShareChange);
  onShareChangeRef.current = onShareChange;

  useEffect(() => {
    void attempt; // re-run on Retry
    let cancelled = false;
    setState({ status: "creating" });
    const load = async () => {
      try {
        const { url } = await createShare(entry.path);
        if (cancelled) return;
        setState({ status: "ready", url });
        onShareChangeRef.current(entry.path, { url });
        if (!wasShared.current) {
          const copied = await copyText(url);
          if (cancelled) return;
          toast(
            copied ? `Link copied: ${url}` : "Link ready — copy it below.",
            copied ? "success" : "info",
          );
        }
      } catch (cause) {
        if (cancelled) return;
        setState({
          status: "error",
          message:
            cause instanceof ApiError
              ? cause.message
              : "Couldn't create the share link. Try again.",
        });
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [attempt, entry.path, toast]);

  const onCopy = async () => {
    if (state.status !== "ready") return;
    const copied = await copyText(state.url);
    toast(
      copied ? "Link copied" : "Couldn't copy automatically — select the link and copy it.",
      copied ? "success" : "info",
    );
  };

  const onStopSharing = async () => {
    if (removing) return;
    setRemoving(true);
    try {
      await removeShare(entry.path);
      onShareChangeRef.current(entry.path, null);
      toast("Link removed — the shared URL no longer works.", "success");
      onClose();
    } catch (cause) {
      toast(
        cause instanceof ApiError ? cause.message : "Couldn't remove the share link. Try again.",
        "error",
      );
      setRemoving(false);
    }
  };

  return (
    <Dialog labelledBy="share-dialog-title" onClose={onClose}>
      <div className="flex items-center gap-3 border-b border-border px-6 py-4">
        <h2
          id="share-dialog-title"
          title={entry.name}
          className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink"
        >
          Share {entry.name}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close share dialog"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control text-subtle transition-colors duration-150 hover:bg-muted hover:text-ink"
        >
          <X aria-hidden="true" className="h-[18px] w-[18px]" strokeWidth={1.75} />
        </button>
      </div>

      <div className="px-6 py-6" aria-busy={state.status === "creating" || removing}>
        {state.status === "creating" && (
          <div className="flex items-center gap-3 text-[14px] text-subtle">
            <Loader2 aria-hidden="true" className="spinner h-4 w-4" strokeWidth={1.75} />
            Creating share link…
          </div>
        )}

        {state.status === "error" && (
          <div>
            <p className="flex items-start gap-2 text-[14px] leading-5 text-danger">
              <AlertCircle
                aria-hidden="true"
                className="mt-0.5 h-4 w-4 shrink-0"
                strokeWidth={1.75}
              />
              {state.message}
            </p>
            <button
              type="button"
              onClick={() => setAttempt((value) => value + 1)}
              className="mt-4 h-9 rounded-control bg-accent px-4 text-[13px] font-medium text-surface transition-opacity duration-150 hover:opacity-90"
            >
              Retry
            </button>
          </div>
        )}

        {state.status === "ready" && (
          <>
            <label htmlFor="share-link" className="block text-[14px] font-medium text-ink">
              Share link
            </label>
            <input
              id="share-link"
              type="text"
              aria-label="Share link"
              readOnly
              value={state.url}
              onFocus={(event) => event.currentTarget.select()}
              className="mt-2 h-11 w-full rounded-control border border-border bg-canvas px-3.5 font-mono text-[13px] text-ink transition-colors duration-150 focus:border-accent focus:outline-none"
            />
            <p className="mt-2 text-[13px] leading-5 text-subtle">
              Anyone with this link can download the file. Stop sharing to revoke it immediately.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => void onCopy()}
                className="inline-flex h-10 items-center gap-2 rounded-control bg-accent px-4 text-[14px] font-medium text-surface transition-opacity duration-150 hover:opacity-90"
              >
                <Copy aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
                Copy link
              </button>
              <button
                type="button"
                onClick={() => void onStopSharing()}
                disabled={removing}
                className="inline-flex h-10 items-center gap-2 rounded-control px-3 text-[14px] font-medium text-danger transition-colors duration-150 hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60"
              >
                {removing && (
                  <Loader2 aria-hidden="true" className="spinner h-4 w-4" strokeWidth={1.75} />
                )}
                {removing ? "Stopping…" : "Stop sharing"}
              </button>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}

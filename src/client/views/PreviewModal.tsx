import {
  Download,
  FileAudio,
  FileImage,
  FileQuestion,
  FileText,
  FileVideo,
  File as GenericFile,
  Link2,
  type LucideIcon,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { FileEntry } from "../../shared/files";
import { type PreviewKind, previewKindForName } from "../../shared/media";
import { contentUrl } from "../filesUrls";
import { formatBytes } from "../format";
import { ImageViewer } from "./ImageViewer";

const MAX_TEXT_BYTES = 524288;
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), iframe, video[controls], audio[controls], [tabindex]:not([tabindex="-1"])';

const PREVIEW_ICONS: Readonly<Record<PreviewKind, LucideIcon>> = {
  image: FileImage,
  video: FileVideo,
  audio: FileAudio,
  pdf: FileText,
  text: FileText,
  none: GenericFile,
};

function Spinner({ dark = false }: { dark?: boolean }) {
  return (
    <div
      role="status"
      aria-label="Loading preview"
      className={`spinner h-7 w-7 rounded-pill border-2 border-t-accent ${
        dark ? "border-white/25" : "border-border"
      }`}
    />
  );
}

function DownloadButton({ href, name }: { href: string; name: string }) {
  return (
    <a
      href={href}
      download
      aria-label={`Download ${name}`}
      className="inline-flex h-9 items-center gap-2 rounded-control border border-border bg-surface px-3.5 text-[13px] font-medium text-ink transition-colors duration-150 hover:bg-muted"
    >
      <Download aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
      Download
    </a>
  );
}

function CenteredState({
  icon,
  title,
  detail,
  children,
}: {
  icon: LucideIcon;
  title: string;
  detail?: string;
  children?: ReactNode;
}) {
  const Icon = icon;
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-8 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-pill bg-accent-soft text-accent">
        <Icon aria-hidden="true" className="h-7 w-7" strokeWidth={1.75} />
      </div>
      <p className="mt-5 text-[15px] font-medium text-ink">{title}</p>
      {detail !== undefined && <p className="mt-1.5 text-[13px] text-subtle">{detail}</p>}
      {children}
    </div>
  );
}

function VideoPreview({
  src,
  name,
  downloadUrl,
}: {
  src: string;
  name: string;
  downloadUrl: string;
}) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);

  if (error) {
    return (
      <div
        style={{ backgroundColor: "#0F1115" }}
        className="flex min-h-0 flex-1 flex-col items-center justify-center px-8 text-center"
      >
        <p className="text-[14px] text-surface">
          This format can&apos;t play in your browser — download to view.
        </p>
        <div className="mt-5">
          <DownloadButton href={downloadUrl} name={name} />
        </div>
      </div>
    );
  }

  return (
    <div
      style={{ backgroundColor: "#0F1115" }}
      className="relative flex min-h-0 flex-1 items-center justify-center p-6"
    >
      {!ready && (
        <div className="absolute inset-0 flex items-center justify-center">
          <Spinner dark />
        </div>
      )}
      {/* biome-ignore lint/a11y/useMediaCaption: user-supplied files have no caption track; native controls plus a download fallback */}
      <video
        controls
        preload="metadata"
        playsInline
        src={src}
        onLoadedMetadata={() => setReady(true)}
        onError={() => setError(true)}
        className={`max-h-full max-w-full ${ready ? "" : "opacity-0"}`}
      />
    </div>
  );
}

function AudioPreview({
  src,
  name,
  downloadUrl,
}: {
  src: string;
  name: string;
  downloadUrl: string;
}) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 bg-canvas px-8">
      <div className="flex h-16 w-16 items-center justify-center rounded-pill bg-accent-soft text-accent">
        <FileAudio aria-hidden="true" className="h-7 w-7" strokeWidth={1.75} />
      </div>
      <p className="max-w-[520px] truncate text-[15px] font-medium text-ink">{name}</p>
      {error ? (
        <div className="text-center">
          <p className="text-[14px] text-subtle">
            This audio format can&apos;t play in your browser — download to listen.
          </p>
          <div className="mt-5">
            <DownloadButton href={downloadUrl} name={name} />
          </div>
        </div>
      ) : (
        <div className="relative w-full max-w-[520px]">
          {!ready && (
            <div className="absolute inset-0 flex items-center justify-center">
              <Spinner />
            </div>
          )}
          {/* biome-ignore lint/a11y/useMediaCaption: user-supplied files have no caption track; native controls plus a download fallback */}
          <audio
            controls
            preload="metadata"
            src={src}
            onLoadedMetadata={() => setReady(true)}
            onError={() => setError(true)}
            className={`w-full ${ready ? "" : "opacity-0"}`}
          />
        </div>
      )}
    </div>
  );
}

function PdfPreview({ src }: { src: string }) {
  const [ready, setReady] = useState(false);
  return (
    <div className="relative min-h-0 flex-1 bg-muted">
      {!ready && (
        <div className="absolute inset-0 flex items-center justify-center">
          <Spinner />
        </div>
      )}
      <iframe
        title="PDF preview"
        src={src}
        onLoad={() => setReady(true)}
        className="h-full w-full border-0"
      />
    </div>
  );
}

function TextPreview({
  src,
  name,
  size,
  downloadUrl,
  retryKey,
  onRetry,
}: {
  src: string;
  name: string;
  size: number | null;
  downloadUrl: string;
  retryKey: number;
  onRetry: () => void;
}) {
  const [state, setState] = useState<
    { status: "loading" } | { status: "ready"; text: string } | { status: "error" }
  >({ status: "loading" });

  useEffect(() => {
    void retryKey; // re-run on Retry
    const controller = new AbortController();
    setState({ status: "loading" });
    const load = async () => {
      try {
        const response = await fetch(src, {
          credentials: "same-origin",
          headers: { Range: `bytes=0-${MAX_TEXT_BYTES - 1}` },
          signal: controller.signal,
        });
        if (response.status === 416) {
          setState({ status: "ready", text: "" });
          return;
        }
        if (!response.ok) {
          setState({ status: "error" });
          return;
        }
        setState({ status: "ready", text: await response.text() });
      } catch {
        if (!controller.signal.aborted) setState({ status: "error" });
      }
    };
    void load();
    return () => controller.abort();
  }, [src, retryKey]);

  if (state.status === "error") {
    return (
      <CenteredState
        icon={FileQuestion}
        title="Couldn't load this file."
        detail="Try again, or download the file to read it."
      >
        <div className="mt-5 flex items-center gap-3">
          <button
            type="button"
            onClick={onRetry}
            className="h-9 rounded-control bg-accent px-4 text-[13px] font-medium text-surface transition-opacity duration-150 hover:opacity-90"
          >
            Retry
          </button>
          <DownloadButton href={downloadUrl} name={name} />
        </div>
      </CenteredState>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {size !== null && size > MAX_TEXT_BYTES && (
        <p className="border-b border-border bg-canvas px-6 py-2 text-[12px] text-subtle">
          Showing the first 512 KB of {formatBytes(size)}.
        </p>
      )}
      {state.status === "loading" ? (
        <div className="flex flex-1 items-center justify-center">
          <Spinner />
        </div>
      ) : (
        <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words bg-surface p-6 font-mono text-[13px] leading-6 text-ink">
          {state.text}
        </pre>
      )}
    </div>
  );
}

export function PreviewModal({
  entry,
  onClose,
}: {
  entry: FileEntry;
  parentSegments: string[];
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [retryKey, setRetryKey] = useState(0);
  const retry = () => setRetryKey((value) => value + 1);

  const inlineUrl = contentUrl(entry.path, "inline");
  const downloadUrl = contentUrl(entry.path, "attachment");
  const kind = entry.kind === "file" ? previewKindForName(entry.name) : null;
  const Icon =
    entry.kind === "symlink"
      ? Link2
      : entry.kind === "other"
        ? FileQuestion
        : (PREVIEW_ICONS[kind ?? "none"] ?? GenericFile);

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || dialogRef.current === null) return;
      const focusables = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE),
      ).filter((element) => element.offsetParent !== null || element === document.activeElement);
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (first === undefined || last === undefined) {
        event.preventDefault();
        return;
      }
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      } else if (!dialogRef.current.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, []);

  const renderBody = () => {
    if (entry.kind === "symlink") {
      return <CenteredState icon={Link2} title="Preview not available for this item." />;
    }
    if (entry.kind === "other") {
      return (
        <CenteredState icon={FileQuestion} title="No preview — download only.">
          <div className="mt-5">
            <DownloadButton href={downloadUrl} name={entry.name} />
          </div>
        </CenteredState>
      );
    }
    switch (kind) {
      case "image":
        return <ImageViewer key={retryKey} src={inlineUrl} name={entry.name} onRetry={retry} />;
      case "video":
        return <VideoPreview src={inlineUrl} name={entry.name} downloadUrl={downloadUrl} />;
      case "audio":
        return <AudioPreview src={inlineUrl} name={entry.name} downloadUrl={downloadUrl} />;
      case "pdf":
        return <PdfPreview src={inlineUrl} />;
      case "text":
        return (
          <TextPreview
            src={inlineUrl}
            name={entry.name}
            size={entry.size}
            downloadUrl={downloadUrl}
            retryKey={retryKey}
            onRetry={retry}
          />
        );
      default:
        return (
          <CenteredState icon={FileQuestion} title="No preview — download only.">
            <div className="mt-5">
              <DownloadButton href={downloadUrl} name={entry.name} />
            </div>
          </CenteredState>
        );
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close preview"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-ink/40"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="preview-title"
        className="relative flex h-[88vh] w-[min(1100px,94vw)] flex-col overflow-hidden rounded-card border border-border bg-surface shadow-quiet"
      >
        <div className="flex items-center gap-3 border-b border-border px-6 py-4">
          <span
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-muted text-subtle"
          >
            <Icon className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </span>
          <h2
            id="preview-title"
            title={entry.name}
            className="min-w-0 truncate text-[15px] font-semibold text-ink"
          >
            {entry.name}
          </h2>
          <span className="shrink-0 text-[13px] text-subtle">
            {entry.kind === "file" && entry.size !== null ? formatBytes(entry.size) : ""}
          </span>
          <div className="ml-auto flex items-center gap-2">
            {entry.kind === "file" && <DownloadButton href={downloadUrl} name={entry.name} />}
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="flex h-9 w-9 items-center justify-center rounded-control text-subtle transition-colors duration-150 hover:bg-muted hover:text-ink"
            >
              <X aria-hidden="true" className="h-[18px] w-[18px]" strokeWidth={1.75} />
            </button>
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col">{renderBody()}</div>
      </div>
    </div>
  );
}

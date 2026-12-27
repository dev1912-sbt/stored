import {
  AlertCircle,
  CheckCircle2,
  CircleUserRound,
  Clock,
  ListChecks,
  Loader2,
  LogOut,
  Settings,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../api";
import { withBase } from "../basePath";
import { baseName } from "../entryValidation";
import { formatBytes } from "../format";
import { jobProgressPercent, jobTarget, jobVerb } from "../jobFormat";
import { useJobs } from "../jobs";
import { logout } from "../session";
import { useToast } from "../ui/Toast";
import { Mark } from "./Login";

export function AccountMenu({ onSignedOut }: { onSignedOut: () => void }) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const { toast } = useToast();

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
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
        !menuRef.current?.contains(target) &&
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
  }, [open, close]);

  const onLogOut = async () => {
    if (pending) return;
    setPending(true);
    try {
      await logout();
      onSignedOut();
    } catch (cause) {
      toast(cause instanceof ApiError ? cause.message : "Couldn't sign out. Try again.", "error");
      setPending(false);
    }
  };

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label="Account"
        aria-expanded={open}
        aria-haspopup="true"
        aria-controls="account-menu"
        className="flex h-10 w-10 items-center justify-center rounded-control text-subtle transition-colors duration-150 hover:bg-muted hover:text-ink"
      >
        <CircleUserRound aria-hidden="true" className="h-5 w-5" strokeWidth={1.75} />
      </button>

      {open && (
        <section
          ref={menuRef}
          id="account-menu"
          aria-label="Account menu"
          className="absolute right-0 z-40 mt-2 w-48 rounded-card border border-border bg-surface p-1.5 shadow-quiet"
        >
          <a
            href={withBase("/settings")}
            onClick={() => close(false)}
            className="flex h-10 items-center gap-3 rounded-control px-3 text-[14px] text-ink transition-colors duration-150 hover:bg-muted"
          >
            <Settings
              aria-hidden="true"
              className="h-[18px] w-[18px] text-subtle"
              strokeWidth={1.75}
            />
            Settings
          </a>
          <button
            type="button"
            onClick={() => void onLogOut()}
            disabled={pending}
            aria-busy={pending}
            className="flex h-10 w-full items-center gap-3 rounded-control px-3 text-[14px] text-ink transition-colors duration-150 hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60"
          >
            {pending ? (
              <Loader2
                aria-hidden="true"
                className="spinner h-[18px] w-[18px] text-subtle"
                strokeWidth={1.75}
              />
            ) : (
              <LogOut
                aria-hidden="true"
                className="h-[18px] w-[18px] text-subtle"
                strokeWidth={1.75}
              />
            )}
            {pending ? "Signing out…" : "Log out"}
          </button>
        </section>
      )}
    </div>
  );
}

function JobsButton() {
  const { jobs, activeCount } = useJobs();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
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
  }, [open, close]);

  const active = jobs.filter((job) => job.state === "queued" || job.state === "running");
  const recent = jobs.filter((job) => job.state !== "queued" && job.state !== "running");

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label="Jobs"
        aria-expanded={open}
        aria-haspopup="true"
        aria-controls="jobs-tray"
        className="relative flex h-10 w-10 items-center justify-center rounded-control text-subtle transition-colors duration-150 hover:bg-muted hover:text-ink"
      >
        <ListChecks aria-hidden="true" className="h-5 w-5" strokeWidth={1.75} />
        {activeCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-pill bg-accent px-1 text-[11px] font-semibold text-surface">
            {activeCount}
          </span>
        )}
      </button>

      {open && (
        <section
          ref={panelRef}
          id="jobs-tray"
          aria-label="Jobs"
          className="absolute right-0 z-40 mt-2 max-h-[420px] w-[360px] overflow-y-auto rounded-card border border-border bg-surface shadow-quiet"
        >
          <div className="flex h-11 items-center border-b border-border px-4">
            <h2 className="text-[14px] font-semibold text-ink">Jobs</h2>
          </div>
          {jobs.length === 0 && (
            <p className="px-4 py-10 text-center text-[14px] text-subtle">No jobs yet.</p>
          )}
          {active.length > 0 && (
            <div>
              <h3 className="px-4 pb-1 pt-3 text-[12px] font-medium text-subtle">Active</h3>
              {active.map((job) => {
                const pct = jobProgressPercent(job);
                const target = jobTarget(job);
                return (
                  <div key={job.id} className="border-b border-border/60 px-4 py-3 last:border-b-0">
                    <div className="flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
                      <span className="min-w-0 truncate" title={job.path}>
                        {jobVerb(job.type, job.state)} &ldquo;{baseName(job.path)}&rdquo;
                      </span>
                      <span className="shrink-0 text-[12px] tabular-nums text-subtle">
                        {job.state === "queued" ? "Waiting…" : `${pct}%`}
                      </span>
                    </div>
                    {job.state === "running" && (
                      <>
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-pill bg-muted">
                          <div
                            className="h-full rounded-pill bg-accent transition-[width] duration-150"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <p className="mt-1.5 text-[12px] tabular-nums text-subtle">
                          {formatBytes(job.bytesDone)} / {formatBytes(job.bytesTotal)}
                          {target !== null ? ` · → ${target}` : ""}
                        </p>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {recent.length > 0 && (
            <div>
              <h3 className="px-4 pb-1 pt-3 text-[12px] font-medium text-subtle">Recent</h3>
              {recent.map((job) => {
                const Icon =
                  job.state === "done"
                    ? CheckCircle2
                    : job.state === "failed"
                      ? AlertCircle
                      : Clock;
                const tone =
                  job.state === "done"
                    ? "text-success"
                    : job.state === "failed"
                      ? "text-danger"
                      : "text-subtle";
                const target = jobTarget(job);
                return (
                  <div
                    key={job.id}
                    className="flex items-start gap-2.5 border-b border-border/60 px-4 py-3 last:border-b-0"
                  >
                    <Icon
                      aria-hidden="true"
                      className={`mt-0.5 h-[18px] w-[18px] shrink-0 ${tone}`}
                      strokeWidth={1.75}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-ink" title={job.path}>
                        {jobVerb(job.type, job.state)} &ldquo;{baseName(job.path)}&rdquo;
                      </p>
                      {job.state === "failed" ? (
                        <p className="mt-0.5 break-words text-[12px] leading-4 text-danger">
                          {job.error ?? "An unexpected error occurred."}
                        </p>
                      ) : (
                        <p className="mt-0.5 text-[12px] text-subtle">
                          {job.state === "interrupted" ? "Interrupted" : "Done"}
                          {target !== null ? ` · → ${target}` : ""}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

export function AppShell({
  title,
  onSignedOut,
  headerActions,
  children,
}: {
  title: ReactNode;
  onSignedOut: () => void;
  headerActions?: ReactNode;
  children: ReactNode;
}) {
  const { connection } = useJobs();
  return (
    <div className="min-h-screen bg-canvas">
      <header className="flex h-16 items-center justify-between border-b border-border bg-surface px-8">
        <div className="flex items-center gap-6">
          <a href={withBase("/files")} className="flex items-center gap-2.5">
            <Mark className="h-7 w-7 text-accent" />
            <span className="text-[16px] font-semibold tracking-[-0.02em] text-ink">stored</span>
          </a>
          <span aria-hidden="true" className="h-5 w-px bg-border" />
          <h1 className="text-[14px] font-medium text-subtle">{title}</h1>
        </div>
        <div className="flex items-center gap-2">
          {headerActions}
          <JobsButton />
          <AccountMenu onSignedOut={onSignedOut} />
        </div>
      </header>
      {connection === "reconnecting" && (
        <div
          role="status"
          className="border-b border-border bg-muted/70 px-8 py-2 text-center text-[13px] text-subtle"
        >
          Reconnecting…
        </div>
      )}
      <main className="mx-auto w-full max-w-[1100px] px-8 py-10">{children}</main>
    </div>
  );
}

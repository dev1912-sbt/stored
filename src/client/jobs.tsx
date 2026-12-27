import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Job, JobState } from "../shared/jobs";
import { withBase } from "./basePath";
import { fetchJobs } from "./filesApi";
import { reactToJobEvent } from "./jobToasts";
import { useToast } from "./ui/Toast";

export type FilesChangedEvent = { refresh: true } | { path: string };
export type FileChangeListener = (event: FilesChangedEvent) => void;
export type JobsConnection = "connected" | "reconnecting";

export interface JobsContextValue {
  jobs: Job[];
  connection: JobsConnection;
  activeCount: number;
  subscribe: (listener: FileChangeListener) => () => void;
}

const JobsContext = createContext<JobsContextValue | null>(null);

function isActive(state: JobState): boolean {
  return state === "queued" || state === "running";
}

function rank(job: Job): number {
  return job.finishedAt !== null
    ? job.finishedAt
    : job.startedAt !== null
      ? job.startedAt
      : job.createdAt;
}

function mergeJobs(current: Job[], incoming: Job[]): Job[] {
  const byId = new Map(current.map((job) => [job.id, job]));
  for (const job of incoming) {
    const existing = byId.get(job.id);
    if (existing === undefined || rank(job) >= rank(existing)) byId.set(job.id, job);
  }
  const all = Array.from(byId.values());
  return [
    ...all.filter((job) => isActive(job.state)),
    ...all
      .filter((job) => !isActive(job.state))
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 50),
  ];
}

function upsertJob(current: Job[], job: Job): Job[] {
  const index = current.findIndex((existing) => existing.id === job.id);
  const next =
    index === -1
      ? [job, ...current]
      : current.map((existing) => (existing.id === job.id ? job : existing));
  return [
    ...next.filter((entry) => isActive(entry.state)),
    ...next.filter((entry) => !isActive(entry.state)).slice(0, 50),
  ];
}

/** One SSE stream for the authed app; drives the job tray, toasts and live listing refresh. */
export function JobsProvider({ children }: { children: ReactNode }) {
  const { toast } = useToast();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [connection, setConnection] = useState<JobsConnection>("reconnecting");
  const listeners = useRef(new Set<FileChangeListener>());
  const activeSeen = useRef(new Set<string>());
  const generation = useRef(0);

  const subscribe = useCallback((listener: FileChangeListener) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);

  const notify = useCallback((event: FilesChangedEvent) => {
    for (const listener of listeners.current) {
      listener(event);
    }
  }, []);

  const refreshJobs = useCallback(async () => {
    const gen = generation.current;
    try {
      const { jobs: fetched } = await fetchJobs();
      if (gen !== generation.current) return;
      setJobs((current) => mergeJobs(current, fetched));
    } catch {
      // The SSE stream will reconnect; no need to surface a redundant error toast.
    }
  }, []);

  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    generation.current += 1;
    let cancelled = false;
    const source = new EventSource(withBase("/api/events"));

    const onOpen = () => {
      if (cancelled) return;
      setConnection("connected");
      void refreshJobs();
      notify({ refresh: true });
    };
    const onError = () => {
      if (!cancelled) setConnection("reconnecting");
    };
    const onHello = (event: MessageEvent) => {
      if (cancelled) return;
      try {
        const payload = JSON.parse(event.data) as { jobs?: unknown };
        if (Array.isArray(payload.jobs)) setJobs(payload.jobs as Job[]);
      } catch {
        // Ignore a malformed event.
      }
    };
    const onJob = (event: MessageEvent) => {
      if (cancelled) return;
      let job: Job;
      try {
        job = JSON.parse(event.data) as Job;
      } catch {
        return;
      }
      const reaction = reactToJobEvent(activeSeen.current, job);
      activeSeen.current = new Set(reaction.seen);
      if (reaction.toast !== null) {
        toast(reaction.toast.message, reaction.toast.tone, { key: reaction.toast.key });
      }
      setJobs((current) => upsertJob(current, job));
    };
    const onFilesChanged = (event: MessageEvent) => {
      if (cancelled) return;
      try {
        const payload = JSON.parse(event.data) as { path?: unknown };
        if (typeof payload.path === "string") notify({ path: payload.path });
      } catch {
        // Ignore a malformed event.
      }
    };
    const onFocus = () => {
      if (cancelled) return;
      void refreshJobs();
      notify({ refresh: true });
    };

    source.addEventListener("open", onOpen);
    source.addEventListener("error", onError);
    source.addEventListener("hello", onHello as EventListener);
    source.addEventListener("job", onJob as EventListener);
    source.addEventListener("files-changed", onFilesChanged as EventListener);
    window.addEventListener("focus", onFocus);

    return () => {
      cancelled = true;
      generation.current += 1;
      source.close();
      window.removeEventListener("focus", onFocus);
    };
  }, [refreshJobs, notify, toast]);

  const value = useMemo<JobsContextValue>(
    () => ({
      jobs,
      connection,
      activeCount: jobs.filter((job) => isActive(job.state)).length,
      subscribe,
    }),
    [jobs, connection, subscribe],
  );

  return <JobsContext.Provider value={value}>{children}</JobsContext.Provider>;
}

export function useJobs(): JobsContextValue {
  const context = useContext(JobsContext);
  if (context === null) throw new Error("useJobs must be used inside JobsProvider");
  return context;
}

/** Subscribe to `files-changed` / open-and-focus refresh signals without re-subscribing on render. */
export function useFilesChanged(listener: FileChangeListener): void {
  const { subscribe } = useJobs();
  const listenerRef = useRef(listener);
  listenerRef.current = listener;
  useEffect(() => subscribe((event) => listenerRef.current(event)), [subscribe]);
}

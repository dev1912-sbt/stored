export type JobType = "copy" | "move" | "delete";

export type JobState = "queued" | "running" | "done" | "failed" | "interrupted";

export interface Job {
  id: string;
  type: JobType;
  path: string;
  destination: string | null;
  state: JobState;
  bytesTotal: number;
  bytesDone: number;
  error: string | null;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
}

export const JOBS_PAGE_LIMIT = 50;
export const JOBS_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

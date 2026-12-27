import type { Job, JobState, JobType } from "../shared/jobs";

const ACTIVE_VERB: Readonly<Record<JobType, string>> = {
  copy: "Copying",
  move: "Moving",
  delete: "Deleting",
};

const DONE_VERB: Readonly<Record<JobType, string>> = {
  copy: "Copied",
  move: "Moved",
  delete: "Deleted",
};

const BASE_VERB: Readonly<Record<JobType, string>> = {
  copy: "Copy",
  move: "Move",
  delete: "Delete",
};

export function jobVerb(type: JobType, state: JobState): string {
  if (state === "queued" || state === "running") return ACTIVE_VERB[type];
  if (state === "done") return DONE_VERB[type];
  return BASE_VERB[type];
}

export function jobProgressPercent(job: Job): number {
  if (job.bytesTotal <= 0) return job.state === "running" || job.state === "done" ? 100 : 0;
  return Math.min(100, Math.max(0, Math.round((job.bytesDone / job.bytesTotal) * 100)));
}

export function jobTarget(job: Job): string | null {
  if (job.destination === null) return null;
  return job.destination === "" ? "Files" : job.destination;
}

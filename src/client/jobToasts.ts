import type { Job } from "../shared/jobs";
import { baseName } from "./entryValidation";
import { jobVerb } from "./jobFormat";

export interface JobEventToast {
  message: string;
  tone: "info" | "success" | "error";
  key: string;
}

export interface JobEventReaction {
  seen: ReadonlySet<string>;
  toast: JobEventToast | null;
}

/** Pure toast reaction to one job event; `seen` tracks jobs with an active toast. */
export function reactToJobEvent(
  seen: ReadonlySet<string>,
  job: Pick<Job, "id" | "type" | "path" | "state" | "error">,
): JobEventReaction {
  const key = `job:${job.id}`;
  if (job.state === "queued" || job.state === "running") {
    if (seen.has(job.id)) return { seen, toast: null };
    const next = new Set(seen);
    next.add(job.id);
    return {
      seen: next,
      toast: {
        message: `${jobVerb(job.type, "queued")} "${baseName(job.path)}"…`,
        tone: "info",
        key,
      },
    };
  }
  if (!seen.has(job.id)) return { seen, toast: null };
  const next = new Set(seen);
  next.delete(job.id);
  if (job.state === "done") {
    return {
      seen: next,
      toast: {
        message: `${jobVerb(job.type, "done")} "${baseName(job.path)}".`,
        tone: "success",
        key,
      },
    };
  }
  if (job.state === "failed") {
    return {
      seen: next,
      toast: {
        message: `${jobVerb(job.type, "failed")} failed: ${job.error ?? "An unexpected error occurred."}`,
        tone: "error",
        key,
      },
    };
  }
  return { seen: next, toast: null };
}

import { describe, expect, it } from "vitest";
import { type JobEventToast, reactToJobEvent } from "../../src/client/jobToasts";
import { nextToasts, type ToastItem } from "../../src/client/toastQueue";
import type { Job, JobState } from "../../src/shared/jobs";

type JobEvent = Pick<Job, "id" | "type" | "path" | "state" | "error">;

function jobEvent(state: JobState, error: string | null = null): JobEvent {
  return { id: "j1", type: "delete", path: "sample.png", state, error };
}

function runSequence(events: readonly JobEvent[]) {
  let seen: ReadonlySet<string> = new Set();
  const toasts: (JobEventToast | null)[] = [];
  let stacked: ToastItem[] = [];
  for (const event of events) {
    const reaction = reactToJobEvent(seen, event);
    seen = reaction.seen;
    toasts.push(reaction.toast);
    if (reaction.toast !== null) {
      stacked = nextToasts(stacked, {
        id: stacked.length + 1,
        message: reaction.toast.message,
        tone: reaction.toast.tone,
        key: reaction.toast.key,
      });
    }
  }
  return { toasts, stacked, seen };
}

describe("reactToJobEvent", () => {
  it("shows one active toast then replaces it with the done toast (fast-delete regression)", () => {
    const { toasts, stacked, seen } = runSequence([
      jobEvent("queued"),
      jobEvent("running"),
      jobEvent("done"),
    ]);
    expect(toasts).toEqual([
      { tone: "info", message: 'Deleting "sample.png"…', key: "job:j1" },
      null,
      { tone: "success", message: 'Deleted "sample.png".', key: "job:j1" },
    ]);
    expect(stacked).toEqual([
      { id: 2, tone: "success", message: 'Deleted "sample.png".', key: "job:j1" },
    ]);
    expect([...seen]).toEqual([]);
  });

  it("replaces the active toast with the error toast on failure", () => {
    const { toasts, stacked } = runSequence([jobEvent("queued"), jobEvent("failed", "boom")]);
    expect(toasts).toEqual([
      { tone: "info", message: 'Deleting "sample.png"…', key: "job:j1" },
      { tone: "error", message: "Delete failed: boom", key: "job:j1" },
    ]);
    expect(stacked).toEqual([
      { id: 2, tone: "error", message: "Delete failed: boom", key: "job:j1" },
    ]);
  });

  it("uses the default error message when error is null", () => {
    const { toasts } = runSequence([jobEvent("queued"), jobEvent("failed")]);
    expect(toasts[1]).toEqual({
      tone: "error",
      message: "Delete failed: An unexpected error occurred.",
      key: "job:j1",
    });
  });

  it("ignores a terminal event without a prior active event", () => {
    for (const state of ["done", "failed", "interrupted"] as const) {
      const seen: ReadonlySet<string> = new Set(["other"]);
      const reaction = reactToJobEvent(seen, jobEvent(state));
      expect(reaction.toast).toBeNull();
      expect(reaction.seen).toBe(seen);
      expect([...reaction.seen]).toEqual(["other"]);
    }
  });

  it("emits only the first active toast for duplicate active events", () => {
    const { toasts, seen } = runSequence([jobEvent("queued"), jobEvent("running")]);
    expect(toasts[0]).toEqual({
      tone: "info",
      message: 'Deleting "sample.png"…',
      key: "job:j1",
    });
    expect(toasts[1]).toBeNull();
    expect([...seen]).toEqual(["j1"]);
  });

  it("clears seen and emits no toast on interrupted after an active event", () => {
    const { toasts, seen } = runSequence([jobEvent("running"), jobEvent("interrupted")]);
    expect(toasts).toEqual([
      { tone: "info", message: 'Deleting "sample.png"…', key: "job:j1" },
      null,
    ]);
    expect([...seen]).toEqual([]);
  });

  it("never mutates the input set", () => {
    const input = new Set(["other"]);
    const active = reactToJobEvent(input, jobEvent("queued"));
    expect([...input]).toEqual(["other"]);
    expect([...active.seen]).toEqual(["other", "j1"]);
    const terminal = reactToJobEvent(active.seen, jobEvent("done"));
    expect([...active.seen]).toEqual(["other", "j1"]);
    expect([...terminal.seen]).toEqual(["other"]);
  });
});

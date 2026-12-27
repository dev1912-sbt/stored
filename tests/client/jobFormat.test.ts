import { describe, expect, it } from "vitest";
import { jobProgressPercent, jobTarget, jobVerb } from "../../src/client/jobFormat";
import type { Job, JobState, JobType } from "../../src/shared/jobs";

function job(overrides: Partial<Job> = {}): Job {
  return {
    id: "a".repeat(32),
    type: "copy",
    path: "folder/a.txt",
    destination: "dest",
    state: "running",
    bytesTotal: 200,
    bytesDone: 50,
    error: null,
    createdAt: 1,
    startedAt: 2,
    finishedAt: null,
    ...overrides,
  };
}

describe("jobProgressPercent", () => {
  it("computes rounded progress and clamps to 0..100", () => {
    expect(jobProgressPercent(job())).toBe(25);
    expect(jobProgressPercent(job({ bytesDone: 300 }))).toBe(100);
    expect(jobProgressPercent(job({ bytesDone: -10 }))).toBe(0);
  });

  it("handles zero-byte jobs", () => {
    expect(jobProgressPercent(job({ bytesTotal: 0, state: "running" }))).toBe(100);
    expect(jobProgressPercent(job({ bytesTotal: 0, state: "done" }))).toBe(100);
    expect(jobProgressPercent(job({ bytesTotal: 0, state: "queued" }))).toBe(0);
  });
});

describe("jobVerb", () => {
  const cases: Array<[JobType, JobState, string]> = [
    ["copy", "queued", "Copying"],
    ["copy", "running", "Copying"],
    ["copy", "done", "Copied"],
    ["copy", "failed", "Copy"],
    ["move", "running", "Moving"],
    ["move", "done", "Moved"],
    ["delete", "queued", "Deleting"],
    ["delete", "done", "Deleted"],
    ["delete", "interrupted", "Delete"],
  ];
  it.each(cases)("maps %s / %s -> %s", (type, state, expected) => {
    expect(jobVerb(type, state)).toBe(expected);
  });
});

describe("jobTarget", () => {
  it("returns null for delete and a readable destination otherwise", () => {
    expect(jobTarget(job({ type: "delete", destination: null }))).toBeNull();
    expect(jobTarget(job({ destination: "" }))).toBe("Files");
    expect(jobTarget(job({ destination: "a/b" }))).toBe("a/b");
  });
});

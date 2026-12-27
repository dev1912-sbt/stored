import { describe, expect, it } from "vitest";
import {
  activeCount,
  startableIds,
  type UploadItem,
  type UploadQueueState,
  uploadPercent,
  uploadReducer,
} from "../../src/client/uploadQueue";

function item(overrides: Partial<UploadItem> = {}): UploadItem {
  return {
    id: "u1",
    name: "a.txt",
    size: 100,
    targetPath: "",
    state: "queued",
    loaded: 0,
    error: null,
    finalName: null,
    ...overrides,
  };
}

function queue(...items: UploadItem[]): UploadQueueState {
  return items;
}

describe("uploadReducer", () => {
  it("enqueues items in order and starts them FIFO", () => {
    let state = uploadReducer([], {
      type: "enqueue",
      items: [item({ id: "u1" }), item({ id: "u2", name: "b.txt" })],
    });
    expect(state.map((entry) => entry.id)).toEqual(["u1", "u2"]);
    expect(startableIds(state, 2)).toEqual(["u1", "u2"]);

    state = uploadReducer(state, { type: "start", id: "u1" });
    expect(state[0]?.state).toBe("uploading");
    expect(activeCount(state)).toBe(2);
    expect(startableIds(state, 2)).toEqual(["u2"]);
    expect(startableIds(state, 1)).toEqual([]);
  });

  it("ignores progress on non-uploading items and clamps loaded to size", () => {
    let state = queue(item({ state: "uploading" }));
    state = uploadReducer(state, { type: "progress", id: "u1", loaded: 250 });
    expect(state[0]?.loaded).toBe(100);
    state = uploadReducer(state, { type: "progress", id: "u1", loaded: -5 });
    expect(state[0]?.loaded).toBe(0);
    state = uploadReducer(state, { type: "progress", id: "missing", loaded: 40 });
    expect(state[0]?.loaded).toBe(0);
    state = uploadReducer(queue(item()), { type: "progress", id: "u1", loaded: 50 });
    expect(state[0]?.loaded).toBe(0);
  });

  it("records finalName on done and error on fail", () => {
    const uploading = uploadReducer(queue(item()), { type: "start", id: "u1" });
    const done = uploadReducer(uploading, { type: "done", id: "u1", finalName: "a (1).txt" });
    expect(done[0]).toMatchObject({
      state: "done",
      loaded: 100,
      error: null,
      finalName: "a (1).txt",
    });
    expect(activeCount(done)).toBe(0);

    const failed = uploadReducer(uploading, { type: "fail", id: "u1", error: "Too large" });
    expect(failed[0]).toMatchObject({ state: "failed", error: "Too large" });
    expect(startableIds(failed, 2)).toEqual([]);
  });

  it("retries failed items back to queued with clean progress", () => {
    const failed = uploadReducer(queue(item({ state: "failed", loaded: 40, error: "Boom" })), {
      type: "retry",
      id: "u1",
    });
    expect(failed[0]).toMatchObject({
      state: "queued",
      loaded: 0,
      error: null,
      finalName: null,
    });
    expect(startableIds(failed, 2)).toEqual(["u1"]);
  });

  it("cancel removes only active items; dismiss removes only finished items", () => {
    const state = queue(
      item({ id: "u1", state: "queued" }),
      item({ id: "u2", state: "uploading" }),
      item({ id: "u3", state: "done" }),
      item({ id: "u4", state: "failed" }),
    );
    expect(uploadReducer(state, { type: "cancel", id: "u3" }).map((i) => i.id)).toEqual([
      "u1",
      "u2",
      "u3",
      "u4",
    ]);
    expect(uploadReducer(state, { type: "cancel", id: "u1" }).map((i) => i.id)).toEqual([
      "u2",
      "u3",
      "u4",
    ]);
    expect(uploadReducer(state, { type: "dismiss", id: "u2" }).map((i) => i.id)).toEqual([
      "u1",
      "u2",
      "u3",
      "u4",
    ]);
    expect(uploadReducer(state, { type: "dismiss", id: "u4" }).map((i) => i.id)).toEqual([
      "u1",
      "u2",
      "u3",
    ]);
    expect(uploadReducer(state, { type: "remove", id: "u2" }).map((i) => i.id)).toEqual([
      "u1",
      "u3",
      "u4",
    ]);
  });

  it("clearFinished keeps queued and uploading items", () => {
    const state = queue(
      item({ id: "u1", state: "uploading" }),
      item({ id: "u2", state: "done" }),
      item({ id: "u3", state: "queued" }),
      item({ id: "u4", state: "failed" }),
    );
    expect(uploadReducer(state, { type: "clearFinished" }).map((i) => i.id)).toEqual(["u1", "u3"]);
  });
});

describe("uploadPercent", () => {
  it("computes rounded percent clamped to 0..100", () => {
    expect(uploadPercent(item({ state: "uploading", loaded: 33 }))).toBe(33);
    expect(uploadPercent(item({ state: "uploading", loaded: 200 }))).toBe(100);
    expect(uploadPercent(item({ state: "uploading", loaded: -1 }))).toBe(0);
    expect(uploadPercent(item({ state: "done", loaded: 0 }))).toBe(100);
  });

  it("returns 0 for zero-byte uploads until done", () => {
    expect(uploadPercent(item({ state: "uploading", size: 0, loaded: 0 }))).toBe(0);
    expect(uploadPercent(item({ state: "queued", size: 0, loaded: 0 }))).toBe(0);
    expect(uploadPercent(item({ state: "done", size: 0, loaded: 0 }))).toBe(100);
  });
});

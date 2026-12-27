import { describe, expect, it } from "vitest";
import { nextToasts, type ToastItem } from "../../src/client/toastQueue";
import type { ToastTone } from "../../src/client/ui/Toast";

function item(
  id: number,
  message: string,
  key: string | null = null,
  tone: ToastTone = "info",
): ToastItem {
  return { id, message, tone, key };
}

describe("nextToasts", () => {
  it("replaces older items with the same key and keeps order and limit", () => {
    const current = [
      item(1, "Deleting a.png…", "job:1"),
      item(2, "Password updated.", null, "success"),
      item(3, "Copying b.png…", "job:2"),
    ];
    const next = nextToasts(current, item(4, 'Deleted "a.png".', "job:1", "success"));
    expect(next.map((entry) => [entry.id, entry.message])).toEqual([
      [2, "Password updated."],
      [3, "Copying b.png…"],
      [4, 'Deleted "a.png".'],
    ]);
  });

  it("drops every older item with the same key", () => {
    const current = [item(1, "a", "job:1"), item(2, "b", "job:1"), item(3, "c", "job:2")];
    expect(nextToasts(current, item(4, "done", "job:1")).map((entry) => entry.id)).toEqual([3, 4]);
  });

  it("lets different keys coexist up to the limit", () => {
    let current: ToastItem[] = [];
    current = nextToasts(current, item(1, "a", "job:1"));
    current = nextToasts(current, item(2, "b", "job:2"));
    current = nextToasts(current, item(3, "c", "job:3"));
    current = nextToasts(current, item(4, "d", "job:4"));
    expect(current.map((entry) => entry.id)).toEqual([2, 3, 4]);
  });

  it("stacks unkeyed toasts with max 3", () => {
    let current: ToastItem[] = [];
    for (let id = 1; id <= 5; id += 1) {
      current = nextToasts(current, item(id, `m${id}`));
    }
    expect(current.map((entry) => entry.id)).toEqual([3, 4, 5]);
  });

  it("stacks a keyed toast normally when no older item has that key", () => {
    const current = [item(1, "a"), item(2, "b", "job:2")];
    const next = nextToasts(current, item(3, "c", "job:3"));
    expect(next.map((entry) => entry.id)).toEqual([1, 2, 3]);
  });

  it("honours a custom limit", () => {
    const current = [item(1, "a", "job:1"), item(2, "b", "job:2")];
    expect(nextToasts(current, item(3, "c", "job:3"), 2).map((entry) => entry.id)).toEqual([2, 3]);
  });
});

export type UploadItemState = "queued" | "uploading" | "done" | "failed";

export interface UploadItem {
  id: string;
  name: string;
  size: number;
  targetPath: string;
  state: UploadItemState;
  loaded: number;
  error: string | null;
  finalName: string | null;
}

export type UploadQueueState = UploadItem[];

export type UploadAction =
  | { type: "enqueue"; items: UploadItem[] }
  | { type: "start"; id: string }
  | { type: "progress"; id: string; loaded: number }
  | { type: "done"; id: string; finalName: string }
  | { type: "fail"; id: string; error: string }
  | { type: "cancel"; id: string }
  | { type: "retry"; id: string }
  | { type: "dismiss"; id: string }
  | { type: "remove"; id: string }
  | { type: "clearFinished" };

function update(
  state: UploadQueueState,
  id: string,
  transform: (item: UploadItem) => UploadItem,
): UploadQueueState {
  let changed = false;
  const next = state.map((item) => {
    if (item.id !== id) return item;
    const updated = transform(item);
    if (updated !== item) changed = true;
    return updated;
  });
  return changed ? next : state;
}

export function uploadReducer(state: UploadQueueState, action: UploadAction): UploadQueueState {
  switch (action.type) {
    case "enqueue":
      return [...state, ...action.items];
    case "start":
      return update(state, action.id, (item) =>
        item.state === "queued" ? { ...item, state: "uploading", loaded: 0, error: null } : item,
      );
    case "progress":
      return update(state, action.id, (item) =>
        item.state === "uploading"
          ? { ...item, loaded: Math.max(0, Math.min(action.loaded, item.size)) }
          : item,
      );
    case "done":
      return update(state, action.id, (item) =>
        item.state === "uploading" || item.state === "queued"
          ? {
              ...item,
              state: "done",
              loaded: item.size,
              error: null,
              finalName: action.finalName,
            }
          : item,
      );
    case "fail":
      return update(state, action.id, (item) =>
        item.state === "uploading" || item.state === "queued"
          ? { ...item, state: "failed", error: action.error }
          : item,
      );
    case "cancel":
      return state.filter(
        (item) => item.id !== action.id || (item.state !== "queued" && item.state !== "uploading"),
      );
    case "retry":
      return update(state, action.id, (item) =>
        item.state === "failed"
          ? { ...item, state: "queued", loaded: 0, error: null, finalName: null }
          : item,
      );
    case "dismiss":
      return state.filter(
        (item) => item.id !== action.id || (item.state !== "done" && item.state !== "failed"),
      );
    case "remove":
      return state.filter((item) => item.id !== action.id);
    case "clearFinished":
      return state.filter((item) => item.state !== "done" && item.state !== "failed");
  }
}

export function activeCount(state: UploadQueueState): number {
  return state.filter((item) => item.state === "queued" || item.state === "uploading").length;
}

/** FIFO queued ids that fit the remaining concurrency slots (default 2). */
export function startableIds(state: UploadQueueState, limit = 2): string[] {
  const uploading = state.filter((item) => item.state === "uploading").length;
  const slots = Math.max(0, limit - uploading);
  if (slots === 0) return [];
  const ids: string[] = [];
  for (const item of state) {
    if (item.state === "queued") {
      ids.push(item.id);
      if (ids.length === slots) break;
    }
  }
  return ids;
}

export function uploadPercent(item: UploadItem): number {
  if (item.state === "done") return 100;
  if (item.size <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((item.loaded / item.size) * 100)));
}

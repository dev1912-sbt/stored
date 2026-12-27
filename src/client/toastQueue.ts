import type { ToastTone } from "./ui/Toast";

export interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
  key: string | null;
}

/** Append a toast; a keyed toast replaces any older toast with the same key. */
export function nextToasts(
  current: readonly ToastItem[],
  added: ToastItem,
  limit = 3,
): ToastItem[] {
  if (added.key !== null) {
    return [...current.filter((item) => item.key !== added.key), added].slice(-limit);
  }
  return [...current.slice(-(limit - 1)), added];
}

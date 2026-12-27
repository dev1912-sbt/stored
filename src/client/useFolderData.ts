import { useCallback, useEffect, useRef, useState } from "react";
import type { FileEntry, FileListing } from "../shared/files";
import { ERROR_CODES } from "../shared/routes";
import { ApiError, apiFetch } from "./api";

export type FolderData =
  | { mode: "loading" }
  | { mode: "folder"; listing: FileListing }
  | { mode: "file"; parentListing: FileListing; entry: FileEntry; parentSegments: string[] }
  | { mode: "not-found" }
  | { mode: "error"; message: string };

function isListing(value: unknown): value is FileListing {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.path === "string" &&
    (record.parent === null || typeof record.parent === "string") &&
    Array.isArray(record.entries)
  );
}

function listingUrl(segments: readonly string[]): string {
  return `/api/files?path=${encodeURIComponent(segments.join("/"))}`;
}

async function fetchListing(segments: readonly string[]): Promise<FileListing> {
  const payload: unknown = await apiFetch<unknown>(listingUrl(segments));
  if (!isListing(payload)) {
    throw new ApiError("Unexpected response from the server.", 0, ERROR_CODES.internal);
  }
  return payload;
}

function messageFor(error: unknown): string {
  return error instanceof ApiError
    ? error.message
    : "Couldn't reach the server. Check that it is running, then try again.";
}

/** Resolves a `/files/…` URL into a folder listing, a file over its parent listing, or a state. */
export function useFolderData(segments: readonly string[]): {
  data: FolderData;
  reload: () => void;
  refresh: () => void;
  setShare: (path: string, share: { url: string } | null) => void;
} {
  const pathKey = segments.join("/");
  const [data, setData] = useState<FolderData>({ mode: "loading" });
  const [attempt, setAttempt] = useState(0);
  const requestId = useRef(0);

  const load = useCallback(
    async (silent: boolean) => {
      const id = ++requestId.current;
      const pathSegments = pathKey === "" ? [] : pathKey.split("/");
      if (!silent) setData({ mode: "loading" });

      try {
        const listing = await fetchListing(pathSegments);
        if (id !== requestId.current) return;
        setData({ mode: "folder", listing });
      } catch (error) {
        if (id !== requestId.current) return;
        if (error instanceof ApiError && error.status === 404 && pathSegments.length > 0) {
          try {
            const parentSegments = pathSegments.slice(0, -1);
            const parentListing = await fetchListing(parentSegments);
            const name = pathSegments[pathSegments.length - 1];
            const entry =
              name === undefined ? undefined : parentListing.entries.find((e) => e.name === name);
            if (id !== requestId.current) return;
            if (entry !== undefined) {
              setData({ mode: "file", parentListing, entry, parentSegments });
            } else {
              setData({ mode: "not-found" });
            }
          } catch (parentError) {
            if (id !== requestId.current) return;
            if (parentError instanceof ApiError && parentError.status === 404) {
              setData({ mode: "not-found" });
            } else {
              setData({ mode: "error", message: messageFor(parentError) });
            }
          }
          return;
        }
        if (error instanceof ApiError && error.status === 404) {
          setData({ mode: "not-found" });
        } else {
          setData({ mode: "error", message: messageFor(error) });
        }
      }
    },
    [pathKey],
  );

  useEffect(() => {
    void attempt; // re-run on Retry
    void load(false);
    return () => {
      requestId.current += 1;
    };
  }, [attempt, load]);

  const setShare = useCallback((path: string, share: { url: string } | null) => {
    const patch = (entries: FileEntry[]): FileEntry[] =>
      entries.map((entry) => (entry.path === path ? { ...entry, share } : entry));
    setData((current) => {
      if (current.mode === "folder") {
        return {
          ...current,
          listing: { ...current.listing, entries: patch(current.listing.entries) },
        };
      }
      if (current.mode === "file") {
        return {
          ...current,
          parentListing: {
            ...current.parentListing,
            entries: patch(current.parentListing.entries),
          },
          entry: current.entry.path === path ? { ...current.entry, share } : current.entry,
        };
      }
      return current;
    });
  }, []);

  return {
    data,
    reload: () => setAttempt((value) => value + 1),
    refresh: () => void load(true),
    setShare,
  };
}

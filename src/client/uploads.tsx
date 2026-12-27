import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { ApiError, type UploadFileHandle, uploadFile } from "./api";
import {
  activeCount as countActive,
  startableIds,
  type UploadItem,
  uploadReducer,
} from "./uploadQueue";

const CONCURRENCY = 2;
const DONE_TTL_MS = 4000;
const RECENT_PATH_TTL_MS = 3000;

export interface UploadsContextValue {
  items: UploadItem[];
  activeCount: number;
  uploadFiles: (files: File[], targetPath: string) => void;
  cancel: (id: string) => void;
  retry: (id: string) => void;
  dismiss: (id: string) => void;
  clearFinished: () => void;
  recentPaths: Set<string>;
  panelOpen: boolean;
  openPanel: () => void;
  closePanel: () => void;
}

const UploadsContext = createContext<UploadsContextValue | null>(null);

/** Tab-scoped upload queue: concurrency 2, per-item lifecycle, leave guard and recent-path highlight. */
export function UploadProvider({ children }: { children: ReactNode }) {
  const [items, dispatch] = useReducer(uploadReducer, []);
  const [recentPaths, setRecentPaths] = useState<Set<string>>(() => new Set());
  const [panelOpen, setPanelOpen] = useState(false);
  const files = useRef(new Map<string, File>());
  const handles = useRef(new Map<string, UploadFileHandle>());
  const doneTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const pathTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const nextId = useRef(1);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    const done = doneTimers.current;
    const paths = pathTimers.current;
    return () => {
      mounted.current = false;
      for (const timer of done.values()) clearTimeout(timer);
      done.clear();
      for (const timer of paths.values()) clearTimeout(timer);
      paths.clear();
    };
  }, []);

  const clearDoneTimer = useCallback((id: string) => {
    const timer = doneTimers.current.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      doneTimers.current.delete(id);
    }
  }, []);

  const markRecent = useCallback((path: string) => {
    setRecentPaths((current) => {
      const next = new Set(current);
      next.add(path);
      return next;
    });
    const existing = pathTimers.current.get(path);
    if (existing !== undefined) clearTimeout(existing);
    pathTimers.current.set(
      path,
      setTimeout(() => {
        pathTimers.current.delete(path);
        if (!mounted.current) return;
        setRecentPaths((current) => {
          if (!current.has(path)) return current;
          const next = new Set(current);
          next.delete(path);
          return next;
        });
      }, RECENT_PATH_TTL_MS),
    );
  }, []);

  const uploadFiles = useCallback((incoming: File[], targetPath: string) => {
    if (incoming.length === 0) return;
    const queued: UploadItem[] = incoming.map((file) => {
      const id = `u${nextId.current}`;
      nextId.current += 1;
      files.current.set(id, file);
      return {
        id,
        name: file.name,
        size: file.size,
        targetPath,
        state: "queued",
        loaded: 0,
        error: null,
        finalName: null,
      };
    });
    dispatch({ type: "enqueue", items: queued });
  }, []);

  useEffect(() => {
    for (const id of startableIds(items, CONCURRENCY)) {
      const item = items.find((candidate) => candidate.id === id);
      const file = files.current.get(id);
      if (item === undefined || file === undefined || handles.current.has(id)) continue;

      dispatch({ type: "start", id });
      const handle = uploadFile(file, item.targetPath, {
        onProgress: (loaded) => {
          if (mounted.current) dispatch({ type: "progress", id, loaded });
        },
      });
      handles.current.set(id, handle);
      void handle.promise.then(
        (entry) => {
          handles.current.delete(id);
          files.current.delete(id);
          if (!mounted.current) return;
          dispatch({ type: "done", id, finalName: entry.name });
          markRecent(entry.path);
          doneTimers.current.set(
            id,
            setTimeout(() => {
              doneTimers.current.delete(id);
              if (mounted.current) dispatch({ type: "remove", id });
            }, DONE_TTL_MS),
          );
        },
        (error: unknown) => {
          handles.current.delete(id);
          if (!mounted.current) return;
          dispatch({
            type: "fail",
            id,
            error: error instanceof ApiError ? error.message : "Upload failed. Try again.",
          });
        },
      );
    }
  }, [items, markRecent]);

  const cancel = useCallback(
    (id: string) => {
      handles.current.get(id)?.abort();
      handles.current.delete(id);
      files.current.delete(id);
      clearDoneTimer(id);
      dispatch({ type: "cancel", id });
    },
    [clearDoneTimer],
  );

  const retry = useCallback((id: string) => {
    if (!files.current.has(id)) return;
    dispatch({ type: "retry", id });
  }, []);

  const dismiss = useCallback(
    (id: string) => {
      clearDoneTimer(id);
      files.current.delete(id);
      dispatch({ type: "dismiss", id });
    },
    [clearDoneTimer],
  );

  const clearFinished = useCallback(() => {
    for (const item of items) {
      if (item.state === "done" || item.state === "failed") {
        clearDoneTimer(item.id);
        files.current.delete(item.id);
      }
    }
    dispatch({ type: "clearFinished" });
  }, [items, clearDoneTimer]);

  const openPanel = useCallback(() => setPanelOpen(true), []);
  const closePanel = useCallback(() => setPanelOpen(false), []);

  const active = countActive(items);
  useEffect(() => {
    if (active === 0) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [active]);

  const value = useMemo<UploadsContextValue>(
    () => ({
      items,
      activeCount: active,
      uploadFiles,
      cancel,
      retry,
      dismiss,
      clearFinished,
      recentPaths,
      panelOpen,
      openPanel,
      closePanel,
    }),
    [
      items,
      active,
      uploadFiles,
      cancel,
      retry,
      dismiss,
      clearFinished,
      recentPaths,
      panelOpen,
      openPanel,
      closePanel,
    ],
  );

  return <UploadsContext.Provider value={value}>{children}</UploadsContext.Provider>;
}

export function useUploads(): UploadsContextValue {
  const context = useContext(UploadsContext);
  if (context === null) throw new Error("useUploads must be used inside UploadProvider");
  return context;
}

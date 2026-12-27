import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { nextToasts, type ToastItem } from "../toastQueue";

export type ToastTone = "success" | "error" | "info";

interface ToastContextValue {
  toast: (message: string, tone?: ToastTone, options?: { key?: string }) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast must be used inside ToastProvider");
  return context;
}

const ICONS = {
  success: CheckCircle2,
  error: AlertCircle,
  info: Info,
} as const;

const TONE_CLASSES = {
  success: "text-success",
  error: "text-danger",
  info: "text-accent",
} as const;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const timers = useRef(
    new Map<number, { key: string | null; timer: ReturnType<typeof setTimeout> }>(),
  );

  const dismiss = useCallback((id: number) => {
    const entry = timers.current.get(id);
    if (entry !== undefined) {
      clearTimeout(entry.timer);
      timers.current.delete(id);
    }
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback(
    (message: string, tone: ToastTone = "info", options?: { key?: string }) => {
      const key = options?.key ?? null;
      if (key !== null) {
        for (const [existingId, existing] of timers.current) {
          if (existing.key === key) {
            clearTimeout(existing.timer);
            timers.current.delete(existingId);
          }
        }
      }
      const id = nextId.current;
      nextId.current += 1;
      setItems((current) => nextToasts(current, { id, message, tone, key }));
      if (tone !== "error") {
        timers.current.set(id, {
          key,
          timer: setTimeout(() => dismiss(id), 5000),
        });
      }
    },
    [dismiss],
  );

  useEffect(() => {
    const active = timers.current;
    return () => {
      for (const entry of active.values()) clearTimeout(entry.timer);
      active.clear();
    };
  }, []);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed bottom-6 right-6 z-50 flex w-full max-w-[360px] flex-col gap-3"
      >
        {items.map((item) => {
          const Icon = ICONS[item.tone];
          return (
            <div
              key={item.id}
              className="pointer-events-auto flex items-start gap-3 rounded-card border border-border bg-surface px-4 py-3.5 shadow-quiet"
            >
              <Icon
                aria-hidden="true"
                className={`mt-0.5 h-[18px] w-[18px] shrink-0 ${TONE_CLASSES[item.tone]}`}
                strokeWidth={1.75}
              />
              <p className="min-w-0 flex-1 text-[14px] leading-5 text-ink [overflow-wrap:anywhere]">
                {item.message}
              </p>
              <button
                type="button"
                onClick={() => dismiss(item.id)}
                aria-label="Dismiss notification"
                className="shrink-0 rounded-control p-1 text-subtle transition-colors duration-150 hover:bg-muted hover:text-ink"
              >
                <X aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

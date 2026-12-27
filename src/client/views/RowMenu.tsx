import { Copy, FolderInput, type LucideIcon, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { type MouseEvent, useCallback, useEffect, useRef, useState } from "react";
import type { FileEntry } from "../../shared/files";

export type RowAction = "rename" | "move" | "copy" | "delete";

const ITEMS: ReadonlyArray<{
  action: RowAction;
  label: string;
  Icon: LucideIcon;
  danger?: boolean;
}> = [
  { action: "rename", label: "Rename", Icon: Pencil },
  { action: "move", label: "Move", Icon: FolderInput },
  { action: "copy", label: "Copy", Icon: Copy },
  { action: "delete", label: "Delete", Icon: Trash2, danger: true },
];

const MENU_WIDTH = 176;
const MENU_HEIGHT = 184;

export function RowMenu({
  entry,
  onAction,
}: {
  entry: FileEntry;
  onAction: (action: RowAction, entry: FileEntry) => void;
}) {
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const close = useCallback((restoreFocus: boolean) => {
    setPosition(null);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (position === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        close(true);
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Node &&
        !menuRef.current?.contains(target) &&
        !triggerRef.current?.contains(target)
      ) {
        close(false);
      }
    };
    const onViewportChange = () => close(false);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("scroll", onViewportChange, true);
    window.addEventListener("resize", onViewportChange);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("scroll", onViewportChange, true);
      window.removeEventListener("resize", onViewportChange);
    };
  }, [position, close]);

  const onToggle = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (position !== null) {
      close(false);
      return;
    }
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect === undefined) return;
    setPosition({
      top: Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - MENU_HEIGHT - 8)),
      left: Math.max(8, Math.min(rect.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 8)),
    });
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={onToggle}
        aria-label={`More actions for ${entry.name}`}
        aria-haspopup="menu"
        aria-expanded={position !== null}
        title="More actions"
        className="inline-flex h-9 w-9 items-center justify-center rounded-control text-subtle opacity-0 transition-colors duration-150 hover:bg-surface hover:text-ink focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100"
      >
        <MoreHorizontal aria-hidden="true" className="h-[18px] w-[18px]" strokeWidth={1.75} />
      </button>
      {position !== null && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={`Actions for ${entry.name}`}
          style={position}
          className="fixed z-50 w-44 rounded-card border border-border bg-surface p-1.5 shadow-quiet"
        >
          {ITEMS.map(({ action, label, Icon, danger }) => (
            <button
              key={action}
              type="button"
              role="menuitem"
              onClick={() => {
                close(true);
                onAction(action, entry);
              }}
              className={`flex h-10 w-full items-center gap-2.5 rounded-control px-3 text-[14px] transition-colors duration-150 hover:bg-muted ${
                danger === true ? "text-danger" : "text-ink"
              }`}
            >
              <Icon
                aria-hidden="true"
                className={`h-[18px] w-[18px] ${danger === true ? "text-danger" : "text-subtle"}`}
                strokeWidth={1.75}
              />
              {label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

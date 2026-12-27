import { ZoomIn, ZoomOut } from "lucide-react";
import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  clampOffset,
  clampScale,
  fitScaleFor,
  maxOffset,
  type Offset,
  type Size,
  zoomAtPoint,
} from "../imageViewerMath";

const BUTTON_STEP = 1.25;
const WHEEL_STEP = 1.1;
const ORIGIN: Offset = { x: 0, y: 0 };

interface ViewerState {
  scale: number;
  offset: Offset;
  mode: "fit" | "manual";
}

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  origin: Offset;
}

function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest("input, textarea, select, [contenteditable='true'], [contenteditable='']") !==
      null
  );
}

export function ImageViewer({
  src,
  name,
  onRetry,
}: {
  src: string;
  name: string;
  onRetry: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const [image, setImage] = useState<Size | null>(null);
  const [viewport, setViewport] = useState<Size>({ width: 0, height: 0 });
  const [viewer, setViewer] = useState<ViewerState>({
    scale: 1,
    offset: ORIGIN,
    mode: "fit",
  });
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (container === null) return;
    const measure = () => {
      const rect = container.getBoundingClientRect();
      setViewport((current) =>
        current.width === rect.width && current.height === rect.height
          ? current
          : { width: rect.width, height: rect.height },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (image === null || viewer.mode !== "fit") return;
    const scale = fitScaleFor(image, viewport);
    setViewer((current) =>
      current.mode === "fit" &&
      current.scale === scale &&
      current.offset.x === 0 &&
      current.offset.y === 0
        ? current
        : { scale, offset: ORIGIN, mode: "fit" },
    );
  }, [image, viewport, viewer.mode]);

  const zoomBy = useCallback(
    (factor: number, anchor: Offset = ORIGIN) => {
      setViewer((current) => {
        const scale = clampScale(current.scale * factor);
        if (scale === current.scale) return current;
        const zoomed = zoomAtPoint(current.scale, scale, current.offset, anchor);
        const imageSize = image ?? { width: viewport.width, height: viewport.height };
        return {
          scale,
          offset: clampOffset(zoomed.offset, imageSize, viewport, scale),
          mode: "manual",
        };
      });
    },
    [image, viewport],
  );

  const fitToScreen = useCallback(() => {
    if (image === null) return;
    setViewer({ scale: fitScaleFor(image, viewport), offset: ORIGIN, mode: "fit" });
  }, [image, viewport]);

  const oneToOne = useCallback(() => {
    if (image === null) return;
    setViewer((current) => ({
      scale: 1,
      offset: clampOffset(current.offset, image, viewport, 1),
      mode: "manual",
    }));
  }, [image, viewport]);

  useEffect(() => {
    const container = containerRef.current;
    if (container === null) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const rect = container.getBoundingClientRect();
      const anchor: Offset = {
        x: event.clientX - rect.left - rect.width / 2,
        y: event.clientY - rect.top - rect.height / 2,
      };
      zoomBy(event.deltaY < 0 ? WHEEL_STEP : 1 / WHEEL_STEP, anchor);
    };
    container.addEventListener("wheel", onWheel, { passive: false });
    return () => container.removeEventListener("wheel", onWheel);
  }, [zoomBy]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || isEditable(event.target)) return;
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        zoomBy(BUTTON_STEP);
      } else if (event.key === "-") {
        event.preventDefault();
        zoomBy(1 / BUTTON_STEP);
      } else if (event.key === "0") {
        event.preventDefault();
        fitToScreen();
      } else if (event.key === "1") {
        event.preventDefault();
        oneToOne();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [zoomBy, fitToScreen, oneToOne]);

  const canPan =
    image !== null &&
    (maxOffset(image, viewport, viewer.scale).x > 0 ||
      maxOffset(image, viewport, viewer.scale).y > 0);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!canPan || dragging || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origin: viewer.offset,
    };
    setDragging(true);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (drag === null || drag.pointerId !== event.pointerId || image === null) return;
    const offset = clampOffset(
      {
        x: drag.origin.x + event.clientX - drag.startX,
        y: drag.origin.y + event.clientY - drag.startY,
      },
      image,
      viewport,
      viewer.scale,
    );
    setViewer((current) => ({ ...current, offset }));
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragRef.current = null;
    setDragging(false);
  };

  const onDoubleClick = () => {
    if (viewer.mode === "fit") oneToOne();
    else fitToScreen();
  };

  const zoomOutDisabled = clampScale(viewer.scale / BUTTON_STEP) === viewer.scale;
  const zoomInDisabled = clampScale(viewer.scale * BUTTON_STEP) === viewer.scale;

  return (
    <>
      <div
        ref={containerRef}
        role="application"
        aria-label="Image viewer canvas"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={onDoubleClick}
        style={{ touchAction: "none" }}
        className={`relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-muted ${
          canPan ? (dragging ? "cursor-grabbing" : "cursor-grab") : "cursor-default"
        }`}
      >
        {error ? (
          <div className="px-6 text-center">
            <p className="text-[14px] text-ink">This image couldn&apos;t be loaded.</p>
            <button
              type="button"
              onClick={onRetry}
              className="mt-4 h-9 rounded-control border border-border bg-surface px-4 text-[13px] font-medium text-ink transition-colors duration-150 hover:bg-muted"
            >
              Retry
            </button>
          </div>
        ) : (
          <>
            {image === null && (
              <div
                role="status"
                aria-label="Loading image"
                className="spinner absolute h-7 w-7 rounded-pill border-2 border-border border-t-accent"
              />
            )}
            <img
              src={src}
              alt={name}
              draggable={false}
              onLoad={(event) => {
                const element = event.currentTarget;
                const size = { width: element.naturalWidth, height: element.naturalHeight };
                setImage(size);
                setViewer({ scale: fitScaleFor(size, viewport), offset: ORIGIN, mode: "fit" });
              }}
              onError={() => setError(true)}
              style={{
                transform: `translate(${viewer.offset.x}px, ${viewer.offset.y}px) scale(${viewer.scale})`,
                transformOrigin: "center center",
              }}
              className="select-none"
            />
          </>
        )}
      </div>
      <footer className="flex items-center justify-center gap-2 border-t border-border px-6 py-3">
        <button
          type="button"
          onClick={() => zoomBy(1 / BUTTON_STEP)}
          disabled={zoomOutDisabled}
          aria-label="Zoom out"
          title="Zoom out (-)"
          className="flex h-9 w-9 items-center justify-center rounded-control text-subtle transition-colors duration-150 hover:bg-muted hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ZoomOut aria-hidden="true" className="h-[18px] w-[18px]" strokeWidth={1.75} />
        </button>
        <span
          aria-live="polite"
          className="min-w-[56px] text-center text-[13px] font-medium tabular-nums text-ink"
        >
          {Math.round(viewer.scale * 100)}%
        </span>
        <button
          type="button"
          onClick={() => zoomBy(BUTTON_STEP)}
          disabled={zoomInDisabled}
          aria-label="Zoom in"
          title="Zoom in (+)"
          className="flex h-9 w-9 items-center justify-center rounded-control text-subtle transition-colors duration-150 hover:bg-muted hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ZoomIn aria-hidden="true" className="h-[18px] w-[18px]" strokeWidth={1.75} />
        </button>
        <span aria-hidden="true" className="mx-1 h-5 w-px bg-border" />
        <button
          type="button"
          onClick={fitToScreen}
          disabled={viewer.mode === "fit"}
          className="h-9 rounded-control px-3 text-[13px] font-medium text-ink transition-colors duration-150 hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
        >
          Fit
        </button>
        <button
          type="button"
          onClick={oneToOne}
          className="h-9 rounded-control px-3 text-[13px] font-medium text-ink transition-colors duration-150 hover:bg-muted"
        >
          1:1
        </button>
      </footer>
    </>
  );
}

import { useCallback, useEffect, useRef, type PointerEvent } from "react";
import { flushSync } from "react-dom";
import { useViewport, type Dimensions } from "@xyflow/react";
import { useI18n } from "@/i18n";
import { PetalTooltip } from "../ui/PetalTooltip";

export const NODE_WIDTH = 128;
export const NODE_HEIGHT = 42;

export function nodeSize({ width, height }: Partial<Dimensions> = {}): Dimensions {
  const bound = (value: number | undefined, fallback: number, min: number, max: number) =>
    value !== undefined && Number.isFinite(value)
      ? Math.min(max, Math.max(min, Math.round(value)))
      : fallback;
  return {
    width: bound(width, NODE_WIDTH, 80, 640),
    height: bound(height, NODE_HEIGHT, 36, 480),
  };
}

interface Drag {
  target: HTMLButtonElement;
  id: number;
  frame: number;
  x: number;
  y: number;
  zoom: number;
  size: Dimensions;
  renderedHeight: number;
}

export function NodeSizeGrip({ size, preview, commit }: {
  size: Dimensions;
  preview: (next: Dimensions | undefined) => void;
  commit: (next: Dimensions) => void;
}) {
  const { t } = useI18n();
  const { zoom } = useViewport();
  const drag = useRef<Drag | null>(null);

  const cancel = useCallback(() => {
    const start = drag.current;
    if (!start) return;
    drag.current = null;
    cancelAnimationFrame(start.frame);
    if (start.target.hasPointerCapture(start.id)) start.target.releasePointerCapture(start.id);
    preview(undefined);
  }, [preview]);

  useEffect(() => {
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("blur", cancel);
      cancel();
    };
  }, [cancel]);

  function change(event: PointerEvent, finish = false) {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    const dx = Math.round((event.clientX - start.x) / start.zoom);
    const dy = Math.round((event.clientY - start.y) / start.zoom);
    // Horizontal drags should let wrapped text shrink back to its natural height.
    const next = nodeSize({
      width: start.size.width + dx,
      height: dy ? start.renderedHeight + dy : start.size.height,
    });
    // Apply only the last move before layout. A pending React update can
    // otherwise resize the node inside React Flow's own resize delivery.
    cancelAnimationFrame(start.frame);
    if (!finish) {
      start.frame = requestAnimationFrame(() => flushSync(() => preview(next)));
      return;
    }
    drag.current = null;
    preview(undefined);
    if (next.width !== start.size.width || next.height !== start.size.height) commit(next);
  }

  return (
    <span
      data-find-ignore
      className="petal-flow-grip nodrag nopan"
      style={{ scale: 1 / zoom, transformOrigin: "35% 35%" }}
    >
      <PetalTooltip label={t("flowchartCard.resizeHelp")} side="top">
        <button
          type="button"
          tabIndex={0}
          aria-label={t("flowchartCard.resize")}
          aria-description={t("flowchartCard.resizeHelp")}
          onMouseDown={(event) => event.preventDefault()}
          onPointerDown={(event) => {
            if (event.button !== 0 || !event.isPrimary || drag.current) return;
            event.stopPropagation();
            const target = event.currentTarget;
            target.focus({ preventScroll: true });
            target.setPointerCapture(event.pointerId);
            drag.current = {
              target, size, zoom, id: event.pointerId, frame: 0, x: event.clientX, y: event.clientY,
              renderedHeight: target.closest<HTMLElement>(".petal-flow-step")?.offsetHeight ?? size.height,
            };
            preview(size);
          }}
          onPointerMove={(event) => change(event)}
          onPointerUp={(event) => change(event, true)}
          onLostPointerCapture={(event) => {
            if (drag.current?.id === event.pointerId) cancel();
          }}
          onPointerCancel={cancel}
          onClick={(event) => event.stopPropagation()}
          onDoubleClick={(event) => {
            event.stopPropagation();
            commit(nodeSize());
          }}
          onKeyDown={(event) => {
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            event.stopPropagation();
            if (event.key === "Escape") {
              event.preventDefault();
              if (drag.current) cancel();
              else event.currentTarget.closest<HTMLElement>(".react-flow__node")?.focus();
              return;
            }
            if (drag.current) return;
            const step = event.shiftKey ? 1 : 8;
            let { width, height } = size;
            switch (event.key) {
              case "ArrowLeft": width -= step; break;
              case "ArrowRight": width += step; break;
              case "ArrowUp": height -= step; break;
              case "ArrowDown": height += step; break;
              case "Home": width = NODE_WIDTH; height = NODE_HEIGHT; break;
              default: return;
            }
            event.preventDefault();
            commit(nodeSize({ width, height }));
          }}
        />
      </PetalTooltip>
    </span>
  );
}

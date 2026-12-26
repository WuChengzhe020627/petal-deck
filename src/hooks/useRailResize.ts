import { useEffectEvent, useLayoutEffect, useState } from "react";
import { railWidth, type RailSide } from "@/lib/railWidth";

interface RailResizeOptions {
  side: RailSide;
  width: number;
  collapsed: boolean;
  onWidthChange: (value: number) => void;
  onWidthCommit: (value: number) => void;
}

export function useRailResize({
  side, width, collapsed, onWidthChange, onWidthCommit,
}: RailResizeOptions) {
  const [drag, setDrag] = useState<{ x: number; width: number; limit: number } | null>(null);
  const preview = useEffectEvent(onWidthChange);
  const commit = useEffectEvent(onWidthCommit);

  useLayoutEffect(() => {
    if (!drag) return;
    if (collapsed) {
      setDrag(null);
      return;
    }
    let latest = drag.width;
    const visible = Math.min(drag.limit, drag.width);
    const move = (event: MouseEvent) => {
      const dx = (event.clientX - drag.x) * (side === "left" ? 1 : -1);
      // Drag from the rendered edge. Pushing against the window limit or
      // returning to the starting point preserves the wider preference.
      const size = Math.min(drag.limit, railWidth(side, visible + dx));
      const next = size === visible ? drag.width : size;
      if (latest === next) return;
      latest = next;
      preview(next);
    };
    const finish = () => {
      cleanup();
      setDrag(null);
      if (latest !== drag.width) commit(latest);
    };
    const cleanup = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", finish);
      window.removeEventListener("blur", finish);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", finish);
    window.addEventListener("blur", finish);
    return cleanup;
  }, [drag, side, collapsed]);

  const startResize = (event: React.MouseEvent, available?: number) => {
    if (event.button !== 0 || collapsed || drag) return;
    event.preventDefault();
    const limit = available === undefined ? Infinity : railWidth(side, available);
    setDrag({ x: event.clientX, width, limit });
  };

  return { resizing: !!drag && !collapsed, startResize };
}

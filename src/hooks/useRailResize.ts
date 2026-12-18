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
  const [drag, setDrag] = useState<{ x: number; width: number } | null>(null);
  const preview = useEffectEvent(onWidthChange);
  const commit = useEffectEvent(onWidthCommit);

  useLayoutEffect(() => {
    if (!drag) return;
    if (collapsed) {
      setDrag(null);
      return;
    }
    let latest = drag.width;
    const move = (event: MouseEvent) => {
      const dx = (event.clientX - drag.x) * (side === "left" ? 1 : -1);
      const next = railWidth(side, drag.width + dx);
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

  const startResize = (event: React.MouseEvent) => {
    if (event.button !== 0 || collapsed || drag) return;
    event.preventDefault();
    setDrag({ x: event.clientX, width });
  };

  return { resizing: !!drag && !collapsed, startResize };
}

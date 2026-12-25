import { useCallback, useLayoutEffect, useRef, useState, type PointerEvent } from "react";

const fit = { scale: 1, x: 0, y: 0 };
const maximum = 8;
type View = typeof fit;
type Point = { clientX: number; clientY: number };
type Drag = Point & { id: number; start: View };

// Compare the untransformed, fitted image with the clip area. A letterboxed
// axis stays centered until the zoomed image is large enough to pan.
function constrain(view: View, image: HTMLImageElement, frame: HTMLElement) {
  const limit = (value: number, size: number, available: number) => {
    const distance = Math.max(0, (size * view.scale - available) / 2);
    return Math.min(distance, Math.max(-distance, value));
  };
  return {
    scale: view.scale,
    x: limit(view.x, image.offsetWidth, frame.clientWidth),
    y: limit(view.y, image.offsetHeight, frame.clientHeight),
  };
}

export function useImageZoom(imageId?: string) {
  const frame = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const drag = useRef<Drag | null>(null);
  const [dragging, setDragging] = useState(false);
  const [view, setView] = useState(fit);
  const latest = useRef(fit);

  const stop = useCallback(() => {
    const id = drag.current?.id;
    if (id === undefined) return;
    drag.current = null;
    if (frame.current?.hasPointerCapture(id)) frame.current.releasePointerCapture(id);
    setDragging(false);
  }, []);

  const show = useCallback((next: View) => {
    const target = image.current;
    const container = frame.current;
    latest.current = target && container && next.scale > 1 ? constrain(next, target, container) : fit;
    setView(latest.current);
  }, []);

  const zoom = useCallback((delta: number, point?: Point) => {
    const rect = frame.current?.getBoundingClientRect();
    if (!rect || !image.current) return;
    stop();
    const current = latest.current;
    const scale = delta ? Math.min(maximum, Math.max(1, current.scale + delta)) : 1;
    if (scale === current.scale) return;
    // Preserve the point under the cursor. Toolbar and keyboard use the center.
    const x = point ? point.clientX - rect.left - rect.width / 2 : 0;
    const y = point ? point.clientY - rect.top - rect.height / 2 : 0;
    const ratio = scale / current.scale;
    show({ scale, x: x + (current.x - x) * ratio, y: y + (current.y - y) * ratio });
  }, [show, stop]);

  useLayoutEffect(() => {
    show(fit);
    const element = frame.current;
    if (!element || !imageId) return;
    function wheel(event: WheelEvent) {
      event.preventDefault();
      if (event.deltaY === 0 || drag.current) return;
      const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 300 : 1);
      zoom(-Math.sign(pixels) * Math.min(0.5, Math.abs(pixels) / 240), event);
    }
    const resize = () => show(latest.current);
    element.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("resize", resize);
    window.addEventListener("blur", stop);
    return () => {
      stop();
      element.removeEventListener("wheel", wheel);
      window.removeEventListener("resize", resize);
      window.removeEventListener("blur", stop);
    };
  }, [imageId, show, stop, zoom]);

  return {
    image,
    view,
    zoom,
    dragging,
    atMaximum: view.scale >= maximum,
    frameProps: {
      ref: frame,
      onDoubleClick: (event: Point) => zoom(view.scale > 1 ? 0 : 1, event),
      onPointerDown(event: PointerEvent<HTMLDivElement>) {
        if (view.scale <= 1 || !event.isPrimary || event.button !== 0 || drag.current) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          id: event.pointerId, clientX: event.clientX, clientY: event.clientY, start: view,
        };
        setDragging(true);
      },
      onPointerMove(event: PointerEvent<HTMLDivElement>) {
        const from = drag.current;
        if (!from || from.id !== event.pointerId) return;
        show({
          scale: from.start.scale,
          x: from.start.x + event.clientX - from.clientX,
          y: from.start.y + event.clientY - from.clientY,
        });
      },
      onPointerUp: stop,
      onLostPointerCapture: stop,
      onPointerCancel: stop,
    },
  };
}

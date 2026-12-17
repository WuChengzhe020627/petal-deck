import { useEffect } from "react";

interface ScrollEntry {
  scrolling: boolean;
  hot: boolean;
  timer: number | null;
}

const EDGE_THRESHOLD_PX = 16;
const SCROLL_IDLE_MS = 680;

/**
 * Shows `.petal-scroll` scrollbars ONLY while actively scrolling OR while
 * the pointer hovers near a scrollable edge (prevents the whole-container
 * `:hover` bug from leaving vertical scrollbars visible over canvas cards).
 */
export function usePetalScrollbars(): void {
  useEffect(() => {
    const entries = new WeakMap<HTMLElement, ScrollEntry>();
    const hotElements = new Set<HTMLElement>();

    const getEntry = (el: HTMLElement): ScrollEntry => {
      let entry = entries.get(el);
      if (!entry) {
        entry = { scrolling: false, hot: false, timer: null };
        entries.set(el, entry);
      }
      return entry;
    };

    const syncClass = (el: HTMLElement, entry: ScrollEntry) => {
      if (entry.scrolling || entry.hot) {
        el.classList.add("petal-scroll-active");
      } else {
        el.classList.remove("petal-scroll-active");
      }
    };

    const clearAllHot = () => {
      for (const el of hotElements) {
        const entry = entries.get(el);
        if (entry) {
          entry.hot = false;
          syncClass(el, entry);
        }
      }
      hotElements.clear();
    };

    const evaluatePointerHotEdges = (
      clientX: number,
      clientY: number,
      target: EventTarget | null,
    ) => {
      const nextHot = new Set<HTMLElement>();
      let node: Element | null = target instanceof Element ? target : null;

      while (node) {
        if (
          node instanceof HTMLElement &&
          node.classList.contains("petal-scroll")
        ) {
          const rect = node.getBoundingClientRect();
          const hasVertical = node.scrollHeight > node.clientHeight + 2;
          const hasHorizontal = node.scrollWidth > node.clientWidth + 2;

          const nearRightEdge =
            hasVertical &&
            clientX >= rect.right - EDGE_THRESHOLD_PX &&
            clientX <= rect.right + 4 &&
            clientY >= rect.top &&
            clientY <= rect.bottom;

          const nearBottomEdge =
            hasHorizontal &&
            clientY >= rect.bottom - EDGE_THRESHOLD_PX &&
            clientY <= rect.bottom + 4 &&
            clientX >= rect.left &&
            clientX <= rect.right;

          if (nearRightEdge || nearBottomEdge) {
            nextHot.add(node);
          }
        }
        node = node.parentElement;
      }

      for (const el of hotElements) {
        if (!nextHot.has(el)) {
          const entry = entries.get(el);
          if (entry) {
            entry.hot = false;
            syncClass(el, entry);
          }
          hotElements.delete(el);
        }
      }

      for (const el of nextHot) {
        const entry = getEntry(el);
        entry.hot = true;
        syncClass(el, entry);
        hotElements.add(el);
      }
    };

    const onScroll = (e: Event) => {
      const target = e.target;
      if (
        !(target instanceof HTMLElement) ||
        !target.classList.contains("petal-scroll")
      ) {
        return;
      }
      const entry = getEntry(target);
      entry.scrolling = true;
      syncClass(target, entry);

      if (entry.timer !== null) {
        window.clearTimeout(entry.timer);
      }
      entry.timer = window.setTimeout(() => {
        entry.scrolling = false;
        entry.timer = null;
        syncClass(target, entry);
      }, SCROLL_IDLE_MS);
    };

    const onPointerMove = (e: PointerEvent) => {
      // Preserve thumb visibility while dragging the scrollbar
      if (e.buttons !== 0 && hotElements.size > 0) return;
      evaluatePointerHotEdges(e.clientX, e.clientY, e.target);
    };

    const onPointerUp = (e: PointerEvent) => {
      evaluatePointerHotEdges(e.clientX, e.clientY, e.target);
    };

    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerup", onPointerUp, { passive: true });
    document.addEventListener("mouseleave", clearAllHot);
    window.addEventListener("blur", clearAllHot);

    return () => {
      window.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      document.removeEventListener("mouseleave", clearAllHot);
      window.removeEventListener("blur", clearAllHot);
      clearAllHot();
    };
  }, []);
}

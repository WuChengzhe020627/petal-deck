// A synchronous React commit during a widget's ResizeObserver callback can
// mount shallower search controls. Observing them in the same delivery cycle
// produces skipped notifications in WebKit. Keep initial measurements in the
// layout effect and subscribe to subsequent changes on the next frame.
export function observeSize(target: Element | Element[], callback: ResizeObserverCallback) {
  const observer = new ResizeObserver(callback);
  const frame = requestAnimationFrame(() => {
    for (const el of Array.isArray(target) ? target : [target]) observer.observe(el);
  });
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
  };
}

// Follow the real scroll range while content unfolds. Only scroll within
// this viewport and relinquish control on the reader's first interaction.
export function followScroll(viewport: HTMLElement, content: Element, align: () => void) {
  const user = new AbortController();
  const disconnect = observeSize([content, viewport], align);
  function stop() {
    user.abort();
    disconnect();
  }
  for (const event of ["pointerdown", "wheel", "touchstart", "keydown"]) {
    viewport.addEventListener(event, stop, { passive: true, signal: user.signal });
  }
  align();
  return stop;
}

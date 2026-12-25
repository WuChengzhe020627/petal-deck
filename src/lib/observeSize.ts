// A synchronous React commit during a widget's ResizeObserver callback can
// mount shallower search controls. Observing them in the same delivery cycle
// produces skipped notifications in WebKit. Keep initial measurements in the
// layout effect and subscribe to subsequent changes on the next frame.
export function observeSize(target: Element, callback: ResizeObserverCallback) {
  const observer = new ResizeObserver(callback);
  const frame = requestAnimationFrame(() => observer.observe(target));
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
  };
}

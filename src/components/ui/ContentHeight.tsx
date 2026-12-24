import { useLayoutEffect, useRef, type ReactNode } from "react";

// Only animate the clip. The child lays out at its final width throughout,
// so the row text, focus target and scroll position keep their natural size.
export function ContentHeight({ children, startClosed = false }: {
  children: ReactNode;
  startClosed?: boolean;
}) {
  const inner = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const content = inner.current!;
    const tray = content.parentElement!;
    const fit = () => { tray.style.height = content.offsetHeight + "px"; };
    if (!startClosed) fit();
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    });
    observer.observe(content);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [startClosed]);
  return (
    <div className={`shrink-0 overflow-clip transition-[height] duration-[230ms] ease-out motion-reduce:transition-none ${startClosed ? "h-0" : ""}`}>
      <div ref={inner} className="flow-root">{children}</div>
    </div>
  );
}

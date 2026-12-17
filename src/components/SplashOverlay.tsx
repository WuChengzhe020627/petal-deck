import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";

interface SplashOverlayProps {
  ready: boolean;
  onRevealStart?: () => void;
  onComplete?: () => void;
}

// Guarantees the cold-start splash plays at most once per app launch.
let coldSplashCompleted = false;

export function SplashOverlay({
  ready,
  onRevealStart,
  onComplete,
}: SplashOverlayProps) {
  const prefersReduced = useReducedMotion();
  const [status, setStatus] = useState<"idle" | "playing" | "done">(() =>
    coldSplashCompleted ? "done" : "idle",
  );
  const onRevealStartRef = useRef(onRevealStart);
  const onCompleteRef = useRef(onComplete);
  onRevealStartRef.current = onRevealStart;
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (!ready || coldSplashCompleted) return;

    if (prefersReduced) {
      coldSplashCompleted = true;
      setStatus("done");
      onRevealStartRef.current?.();
      onCompleteRef.current?.();
      return;
    }

    // Let React/TipTap/GridLayout initial commit finish completely before starting
    // GPU-composited CSS keyframes so WebView2 renders at locked 60/120fps.
    const startTimer = window.setTimeout(() => {
      setStatus("playing");
    }, 130);

    const revealTimer = window.setTimeout(() => {
      onRevealStartRef.current?.();
    }, 880);

    const doneTimer = window.setTimeout(() => {
      coldSplashCompleted = true;
      setStatus("done");
      onCompleteRef.current?.();
    }, 1380);

    return () => {
      window.clearTimeout(startTimer);
      window.clearTimeout(revealTimer);
      window.clearTimeout(doneTimer);
    };
  }, [ready, prefersReduced]);

  if (status === "done") return null;

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center petal-shell-bg pointer-events-none select-none overflow-hidden ${
        status === "playing" ? "petal-splash-playing" : ""
      }`}
      aria-hidden="true"
    >
      <div className="relative w-44 h-44 flex items-center justify-center">
        {/* Whisper-soft Radial Sakura Aura (no animated box-shadow rasterization) */}
        <div
          style={{
            background:
              "radial-gradient(circle, rgba(246, 203, 216, 0.72) 0%, rgba(252, 228, 235, 0.28) 54%, rgba(255, 255, 255, 0) 74%)",
            transform: "translate3d(0, 0, 0) scale(0.84)",
          }}
          className="petal-splash-aura absolute w-40 h-40 rounded-full"
        />

        {/* Petal 1 (Back Rose Petal) - articulates independently upper-right */}
        <div
          style={{
            background: "linear-gradient(135deg, #E889A4 0%, #C2436B 100%)",
            transform: "translate3d(0, 8px, 0) scale(0.78)",
            opacity: 0.58,
          }}
          className="petal-splash-back absolute w-14 h-[68px] rounded-[16px]"
        />

        {/* Petal 2 (Mid Blush Petal) - articulates independently lower-left */}
        <div
          style={{
            background:
              "linear-gradient(135deg, rgba(247,178,196,0.96) 0%, rgba(232,132,162,0.92) 100%)",
            border: "1px solid rgba(255, 255, 255, 0.65)",
            transform: "translate3d(0, 8px, 0) scale(0.82)",
            opacity: 0.64,
          }}
          className="petal-splash-mid absolute w-[60px] h-[72px] rounded-[16px]"
        />

        {/* Petal 3 (Front White Bento Petal) - blooms gently into grid silhouette */}
        <div
          style={{
            background:
              "linear-gradient(135deg, rgba(255,255,255,0.99) 0%, rgba(255,248,250,0.97) 100%)",
            border: "1px solid rgba(242, 224, 231, 0.96)",
            transform: "translate3d(0, 10px, 0) scale(0.84)",
            opacity: 0.78,
          }}
          className="petal-splash-front relative z-10 w-[64px] h-[68px] rounded-[17px] p-2.5 flex flex-col justify-between gap-1.5"
        >
          <div className="flex gap-1.5 flex-1">
            <div className="petal-splash-tile-tl flex-1 rounded-[6px] bg-[#FCE4EB]" />
            <div className="petal-splash-tile-tr flex-1 rounded-[6px] bg-[#C2436B]" />
          </div>
          <div className="petal-splash-tile-bot h-[22px] rounded-[6px] bg-[#F8EBF0]" />
        </div>
      </div>
    </div>
  );
}

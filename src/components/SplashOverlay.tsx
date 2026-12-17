import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

interface SplashOverlayProps {
  ready: boolean;
  onComplete?: () => void;
}

export function SplashOverlay({ ready, onComplete }: SplashOverlayProps) {
  const prefersReduced = useReducedMotion();
  const [phase, setPhase] = useState<"idle" | "bloom" | "expand" | "done">("idle");

  useEffect(() => {
    if (!ready) return;
    if (prefersReduced) {
      setPhase("done");
      onComplete?.();
      return;
    }

    let raf1 = 0;
    let raf2 = 0;
    let expandTimer = 0;
    let doneTimer = 0;

    // Wait 2 animation frames so React + initial workspace paint settle before animating (60/120fps)
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setPhase("bloom");
        expandTimer = window.setTimeout(() => {
          setPhase("expand");
        }, 300);
        doneTimer = window.setTimeout(() => {
          setPhase("done");
          onComplete?.();
        }, 680);
      });
    });

    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      window.clearTimeout(expandTimer);
      window.clearTimeout(doneTimer);
    };
  }, [ready, prefersReduced, onComplete]);

  if (phase === "done") return null;

  const isExpanded = phase === "expand";
  const isBloomed = phase === "bloom" || isExpanded;

  return (
    <AnimatePresence>
      <motion.div
        key="petal-splash-root"
        initial={{ opacity: 1 }}
        animate={{ opacity: isExpanded ? 0 : 1 }}
        transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
        className="fixed inset-0 z-50 flex items-center justify-center petal-shell-bg pointer-events-none select-none overflow-hidden"
        aria-hidden="true"
      >
        <motion.div
          initial={{ scale: 0.92, opacity: 0.85 }}
          animate={{
            scale: isExpanded ? 2.8 : isBloomed ? 1 : 0.92,
            opacity: isExpanded ? 0 : 1,
          }}
          transition={
            isExpanded
              ? { duration: 0.42, ease: [0.22, 1, 0.36, 1] }
              : { type: "spring", stiffness: 320, damping: 24 }
          }
          style={{ willChange: "transform, opacity" }}
          className="relative w-32 h-32 flex items-center justify-center"
        >
          {/* Ambient soft halo */}
          <div
            className="absolute inset-0 rounded-[34px]"
            style={{
              background:
                "linear-gradient(135deg, #FFF5F7 0%, #FCE4EB 50%, #F6CBD8 100%)",
              border: "1px solid rgba(255, 255, 255, 0.88)",
              boxShadow: "0 20px 50px rgba(158, 66, 93, 0.16)",
            }}
          />

          {/* Petal Back (GPU-composited layer, zero heavy SVG filter repaints) */}
          <motion.div
            initial={{ rotate: 0, scale: 0.84, x: 0, y: 0 }}
            animate={{
              rotate: isExpanded ? 24 : isBloomed ? 14 : 0,
              scale: isExpanded ? 1.15 : isBloomed ? 1 : 0.84,
              x: isExpanded ? 18 : 2,
              y: isExpanded ? -10 : -4,
            }}
            transition={{ type: "spring", stiffness: 300, damping: 22 }}
            style={{
              willChange: "transform",
              background: "linear-gradient(135deg, #E889A4 0%, #D46080 100%)",
              boxShadow: "0 10px 24px rgba(158, 66, 93, 0.14)",
            }}
            className="absolute w-14 h-[68px] rounded-[16px]"
          />

          {/* Petal Mid */}
          <motion.div
            initial={{ rotate: 0, scale: 0.88, x: 0, y: 0 }}
            animate={{
              rotate: isExpanded ? -20 : isBloomed ? -10 : 0,
              scale: isExpanded ? 1.18 : isBloomed ? 1 : 0.88,
              x: isExpanded ? -18 : -4,
              y: isExpanded ? -6 : 1,
            }}
            transition={{ type: "spring", stiffness: 320, damping: 23, delay: 0.03 }}
            style={{
              willChange: "transform",
              background:
                "linear-gradient(135deg, rgba(247,178,196,0.94) 0%, rgba(233,139,165,0.9) 100%)",
              border: "1px solid rgba(255, 255, 255, 0.55)",
              boxShadow: "0 10px 24px rgba(158, 66, 93, 0.14)",
            }}
            className="absolute w-[60px] h-[72px] rounded-[16px]"
          />

          {/* Petal Front unfolding into Bento grid silhouette */}
          <motion.div
            initial={{ scale: 0.9, y: 6 }}
            animate={{
              scale: isExpanded ? 1.32 : 1,
              y: isExpanded ? 0 : 2,
            }}
            transition={{ type: "spring", stiffness: 350, damping: 24, delay: 0.05 }}
            style={{
              willChange: "transform",
              background:
                "linear-gradient(135deg, rgba(255,255,255,0.98) 0%, rgba(255,247,249,0.96) 100%)",
              border: "1px solid rgba(255, 255, 255, 0.95)",
              boxShadow: "0 14px 32px rgba(140, 53, 80, 0.18)",
            }}
            className="relative z-10 w-[64px] h-[68px] rounded-[17px] p-2.5 flex flex-col justify-between gap-1.5"
          >
            <div className="flex gap-1.5 flex-1">
              <div className="flex-1 rounded-[6px] bg-[#FCE4EB]" />
              <div className="flex-1 rounded-[6px] bg-[#E37C98]" />
            </div>
            <div className="h-[22px] rounded-[6px] bg-[#F8EBF0]" />
          </motion.div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}

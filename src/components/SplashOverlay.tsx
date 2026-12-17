import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";

interface SplashOverlayProps {
  ready: boolean;
  onComplete?: () => void;
}

// Guarantees the cold-start splash plays at most once per app launch.
let coldSplashCompleted = false;

export function SplashOverlay({ ready, onComplete }: SplashOverlayProps) {
  const prefersReduced = useReducedMotion();
  const [phase, setPhase] = useState<"folded" | "bloom" | "unfold" | "done">(
    () => (coldSplashCompleted ? "done" : "folded"),
  );
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (!ready || coldSplashCompleted) return;

    if (prefersReduced) {
      coldSplashCompleted = true;
      setPhase("done");
      onCompleteRef.current?.();
      return;
    }

    let raf1 = 0;
    let raf2 = 0;
    let unfoldTimer = 0;
    let doneTimer = 0;

    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setPhase("bloom");
        unfoldTimer = window.setTimeout(() => {
          setPhase("unfold");
        }, 520);
        doneTimer = window.setTimeout(() => {
          coldSplashCompleted = true;
          setPhase("done");
          onCompleteRef.current?.();
        }, 1120);
      });
    });

    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      window.clearTimeout(unfoldTimer);
      window.clearTimeout(doneTimer);
    };
  }, [ready, prefersReduced]);

  if (phase === "done") return null;

  const isBloom = phase === "bloom";
  const isUnfold = phase === "unfold";

  return (
    <motion.div
      initial={{ opacity: 1 }}
      animate={{ opacity: isUnfold ? 0 : 1 }}
      transition={
        isUnfold
          ? { duration: 0.44, delay: 0.14, ease: [0.22, 1, 0.36, 1] }
          : { duration: 0.2 }
      }
      style={{ willChange: "opacity" }}
      className="fixed inset-0 z-50 flex items-center justify-center petal-shell-bg pointer-events-none select-none overflow-hidden"
      aria-hidden="true"
    >
      <div className="relative w-44 h-44 flex items-center justify-center">
        {/* Soft Sakura Squircle Aura */}
        <motion.div
          initial={{ scale: 0.88, opacity: 0.7 }}
          animate={{
            scale: isUnfold ? 1.35 : isBloom ? 1 : 0.88,
            opacity: isUnfold ? 0 : 1,
          }}
          transition={
            isUnfold
              ? { duration: 0.48, ease: [0.22, 1, 0.36, 1] }
              : { type: "spring", stiffness: 220, damping: 24 }
          }
          style={{
            willChange: "transform, opacity",
            background:
              "linear-gradient(135deg, #FFF5F7 0%, #FCE4EB 50%, #F6CBD8 100%)",
            border: "1px solid rgba(255, 255, 255, 0.9)",
            boxShadow: "0 22px 54px rgba(158, 66, 93, 0.15)",
          }}
          className="absolute w-32 h-32 rounded-[34px]"
        />

        {/* Petal 1 (Back Rose Petal) - articulates independently upper-right */}
        <motion.div
          initial={{ rotate: 0, scale: 0.78, x: 0, y: 10, opacity: 0.65 }}
          animate={
            isUnfold
              ? { rotate: 32, scale: 1.12, x: 74, y: -42, opacity: 0 }
              : isBloom
                ? { rotate: 16, scale: 1, x: 14, y: -8, opacity: 1 }
                : { rotate: 0, scale: 0.78, x: 0, y: 10, opacity: 0.65 }
          }
          transition={
            isUnfold
              ? { duration: 0.54, ease: [0.22, 1, 0.36, 1] }
              : { type: "spring", stiffness: 210, damping: 20 }
          }
          style={{
            willChange: "transform, opacity",
            background: "linear-gradient(135deg, #E889A4 0%, #C2436B 100%)",
            boxShadow: "0 10px 26px rgba(158, 66, 93, 0.15)",
          }}
          className="absolute w-14 h-[68px] rounded-[16px]"
        />

        {/* Petal 2 (Mid Blush Petal) - articulates independently lower-left */}
        <motion.div
          initial={{ rotate: 0, scale: 0.82, x: 0, y: 8, opacity: 0.7 }}
          animate={
            isUnfold
              ? { rotate: -26, scale: 1.14, x: -70, y: 32, opacity: 0 }
              : isBloom
                ? { rotate: -12, scale: 1, x: -13, y: 3, opacity: 1 }
                : { rotate: 0, scale: 0.82, x: 0, y: 8, opacity: 0.7 }
          }
          transition={
            isUnfold
              ? { duration: 0.54, delay: 0.04, ease: [0.22, 1, 0.36, 1] }
              : { type: "spring", stiffness: 220, damping: 21, delay: 0.06 }
          }
          style={{
            willChange: "transform, opacity",
            background:
              "linear-gradient(135deg, rgba(247,178,196,0.95) 0%, rgba(232,132,162,0.9) 100%)",
            border: "1px solid rgba(255, 255, 255, 0.58)",
            boxShadow: "0 10px 26px rgba(158, 66, 93, 0.14)",
          }}
          className="absolute w-[60px] h-[72px] rounded-[16px]"
        />

        {/* Petal 3 (Front White Bento Petal) - blooms gently into grid silhouette */}
        <motion.div
          initial={{ scale: 0.86, y: 12, opacity: 0.8 }}
          animate={
            isUnfold
              ? { scale: 1.56, y: 0, opacity: 0 }
              : isBloom
                ? { scale: 1, y: 0, opacity: 1 }
                : { scale: 0.86, y: 12, opacity: 0.8 }
          }
          transition={
            isUnfold
              ? { duration: 0.56, delay: 0.06, ease: [0.22, 1, 0.36, 1] }
              : { type: "spring", stiffness: 240, damping: 22, delay: 0.1 }
          }
          style={{
            willChange: "transform, opacity",
            background:
              "linear-gradient(135deg, rgba(255,255,255,0.99) 0%, rgba(255,248,250,0.96) 100%)",
            border: "1px solid rgba(255, 255, 255, 0.96)",
            boxShadow: "0 16px 36px rgba(140, 53, 80, 0.17)",
          }}
          className="relative z-10 w-[64px] h-[68px] rounded-[17px] p-2.5 flex flex-col justify-between gap-1.5"
        >
          <div className="flex gap-1.5 flex-1">
            <motion.div
              animate={
                isUnfold
                  ? { x: -4, y: -3, opacity: 0.6 }
                  : { x: 0, y: 0, opacity: 1 }
              }
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className="flex-1 rounded-[6px] bg-[#FCE4EB]"
            />
            <motion.div
              animate={
                isUnfold
                  ? { x: 4, y: -3, opacity: 0.6 }
                  : { x: 0, y: 0, opacity: 1 }
              }
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className="flex-1 rounded-[6px] bg-[#C2436B]"
            />
          </div>
          <motion.div
            animate={
              isUnfold
                ? { y: 4, opacity: 0.55 }
                : { y: 0, opacity: 1 }
            }
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            className="h-[22px] rounded-[6px] bg-[#F8EBF0]"
          />
        </motion.div>
      </div>
    </motion.div>
  );
}

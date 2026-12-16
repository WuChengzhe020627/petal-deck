import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

export function SplashOverlay({ onDone }: { onDone?: () => void }) {
  const prefersReduced = useReducedMotion();
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const duration = prefersReduced ? 120 : 390;
    const hideTimer = window.setTimeout(() => {
      setVisible(false);
    }, duration);
    const doneTimer = window.setTimeout(() => {
      onDone?.();
    }, duration + 80);

    return () => {
      window.clearTimeout(hideTimer);
      window.clearTimeout(doneTimer);
    };
  }, [onDone, prefersReduced]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="petal-splash"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, scale: prefersReduced ? 1 : 1.03 }}
          transition={{ duration: prefersReduced ? 0.1 : 0.14, ease: "easeOut" }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#FBF1F3] pointer-events-none select-none"
          aria-hidden="true"
        >
          <motion.svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 1024 1024"
            className="w-28 h-28"
            initial={prefersReduced ? { opacity: 1 } : { scale: 0.9, opacity: 0.7 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 360, damping: 24, duration: 0.28 }}
          >
            <defs>
              <linearGradient id="splashBgGrad" x1="12%" y1="8%" x2="88%" y2="92%">
                <stop offset="0%" stopColor="#FFF5F7" />
                <stop offset="48%" stopColor="#FCE4EB" />
                <stop offset="100%" stopColor="#F6CBD8" />
              </linearGradient>
              <linearGradient id="splashRimGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.92" />
                <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.25" />
                <stop offset="100%" stopColor="#E38CA4" stopOpacity="0.35" />
              </linearGradient>
              <linearGradient id="splashPetalBack" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#E889A4" />
                <stop offset="100%" stopColor="#D46080" />
              </linearGradient>
              <linearGradient id="splashPetalMid" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#F7B2C4" stopOpacity="0.92" />
                <stop offset="100%" stopColor="#E98BA5" stopOpacity="0.88" />
              </linearGradient>
              <linearGradient id="splashPetalFront" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.98" />
                <stop offset="100%" stopColor="#FFF7F9" stopOpacity="0.94" />
              </linearGradient>
            </defs>

            <rect
              x="64"
              y="64"
              width="896"
              height="896"
              rx="204"
              ry="204"
              fill="url(#splashBgGrad)"
            />
            <rect
              x="68"
              y="68"
              width="888"
              height="888"
              rx="200"
              ry="200"
              fill="none"
              stroke="url(#splashRimGrad)"
              strokeWidth="6"
            />

            <motion.g
              style={{ transformOrigin: "512px 512px" }}
              initial={prefersReduced ? { rotate: 14 } : { rotate: 2, scale: 0.92, opacity: 0.5 }}
              animate={{ rotate: 14, scale: 1, opacity: 1 }}
              transition={{ type: "spring", stiffness: 320, damping: 22, delay: 0.03 }}
            >
              <rect
                x="348"
                y="236"
                width="380"
                height="460"
                rx="88"
                ry="88"
                fill="url(#splashPetalBack)"
              />
            </motion.g>

            <motion.g
              style={{ transformOrigin: "512px 512px" }}
              initial={prefersReduced ? { rotate: -10 } : { rotate: -1, scale: 0.94, opacity: 0.6 }}
              animate={{ rotate: -10, scale: 1, opacity: 1 }}
              transition={{ type: "spring", stiffness: 340, damping: 23, delay: 0.05 }}
            >
              <rect
                x="276"
                y="274"
                width="396"
                height="476"
                rx="92"
                ry="92"
                fill="url(#splashPetalMid)"
              />
              <rect
                x="279"
                y="277"
                width="390"
                height="470"
                rx="89"
                ry="89"
                fill="none"
                stroke="#FFFFFF"
                strokeOpacity="0.45"
                strokeWidth="4"
              />
            </motion.g>

            <motion.g
              style={{ transformOrigin: "512px 530px" }}
              initial={prefersReduced ? { scale: 1 } : { scale: 0.92, y: 14, opacity: 0.75 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              transition={{ type: "spring", stiffness: 380, damping: 24, delay: 0.07 }}
            >
              <rect
                x="304"
                y="308"
                width="416"
                height="444"
                rx="96"
                ry="96"
                fill="url(#splashPetalFront)"
              />
              <rect
                x="307"
                y="311"
                width="410"
                height="438"
                rx="93"
                ry="93"
                fill="none"
                stroke="#FFFFFF"
                strokeOpacity="0.9"
                strokeWidth="5"
              />
              <rect x="372" y="388" width="128" height="116" rx="34" ry="34" fill="#FCE4EB" />
              <rect x="524" y="388" width="128" height="116" rx="34" ry="34" fill="#E37C98" />
              <rect x="372" y="528" width="280" height="148" rx="36" ry="36" fill="#F8EBF0" />
            </motion.g>
          </motion.svg>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

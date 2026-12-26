import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useRailResize } from "@/hooks/useRailResize";
import { useI18n } from "@/i18n";
import { railTransition } from "@/lib/motion";
import { railSizes } from "@/lib/railWidth";
import type { LumenPanelProps } from "./LumenPanel";

// Reserve a readable strip of canvas and its 8 px divider. The container
// excludes the sidebar, so the limit follows its animation on the same frame.
const canvasAndGap = 300 + 8;

interface Props extends Omit<LumenPanelProps, "fitted"> {
  onWidthChange: (nextWidth: number) => void;
  onWidthCommit: (finalWidth: number) => void;
}

export function LumenRail(props: Props) {
  const { t } = useI18n();
  const { aiPanelCollapsed: collapsed, aiPanelWidth: width } = props.config;
  const prefersReduced = useReducedMotion();
  const fitted = `clamp(${railSizes.right.min}px, 100cqw - ${canvasAndGap}px, ${width}px)`;
  const { startResize, resizing } = useRailResize({
    side: "right",
    width,
    collapsed,
    onWidthChange: props.onWidthChange,
    onWidthCommit: props.onWidthCommit,
  });

  // Start moving immediately, load the conversation on first open, and
  // keep it mounted on subsequent closes so streams and drafts survive.
  const [Panel, setPanel] = useState<typeof import("./LumenPanel").LumenPanel>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (collapsed || Panel) return;
    let active = true;
    setFailed(false);
    void import("./LumenPanel").then(
      module => { if (active) setPanel(() => module.LumenPanel); },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [collapsed, Panel]);

  return (
    <motion.div
      initial={false}
      animate={{
        "--lumen-open": collapsed ? 0 : 1,
        opacity: collapsed ? 0 : 1,
      }}
      style={{ width: `calc((${fitted} + 8px) * var(--lumen-open))` }}
      transition={resizing || prefersReduced ? { duration: 0 } : railTransition}
      inert={collapsed}
      className="h-full shrink-0 overflow-clip flex items-stretch"
      aria-hidden={collapsed}
    >
      {/* 8px concentric gap drag handle between Main Canvas and Lumen Island */}
      <div
        onMouseDown={event => {
          const area = event.currentTarget.closest<HTMLElement>(".petal-work-area");
          startResize(event, area ? area.clientWidth - canvasAndGap : undefined);
        }}
        role="separator"
        aria-orientation="vertical"
        className="w-[8px] shrink-0 cursor-col-resize flex items-center justify-center group"
      >
        <div className="w-[2px] h-10 rounded-full bg-transparent group-hover:bg-[#D96B88]/45 transition-colors" />
      </div>

      {Panel ? <Panel {...props} fitted={fitted} /> : (
        <div style={{ width: fitted }} className="petal-island h-full shrink-0 grid place-items-center rounded-[20px]"
          onDragOver={event => event.preventDefault()} onDrop={event => event.preventDefault()}>
          {failed && <p role="alert" className="text-center text-[13px] px-6">{t("lumen.loadFailed")}</p>}
        </div>
      )}
    </motion.div>
  );
}

import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  ArrowUp,
  ChevronDown,
  Paperclip,
  Plus,
  SlidersHorizontal,
} from "lucide-react";
import { useI18n } from "@/i18n";

interface AiPanelShellProps {
  collapsed: boolean;
  width: number;
  onWidthChange: (nextWidth: number) => void;
  onWidthCommit: (finalWidth: number) => void;
  onOpenSettings: () => void;
}

export function AiPanelShell({
  collapsed,
  width,
  onWidthChange,
  onWidthCommit,
  onOpenSettings,
}: AiPanelShellProps) {
  const { t } = useI18n();
  const prefersReduced = useReducedMotion();
  const [scope, setScope] = useState<"page" | "global">("page");
  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState(false);
  const [resizing, setResizing] = useState(false);
  const latestWidthRef = useRef(width);

  useEffect(() => {
    latestWidthRef.current = width;
  }, [width]);

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = width;
    setResizing(true);

    const onMove = (ev: MouseEvent) => {
      const delta = startX - ev.clientX;
      const clamped = Math.min(540, Math.max(300, startWidth + delta));
      latestWidthRef.current = clamped;
      onWidthChange(clamped);
    };

    const onUp = () => {
      setResizing(false);
      onWidthCommit(latestWidthRef.current);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    setNotice(true);
    setDraft("");
  };

  return (
    <motion.div
      initial={false}
      animate={{
        width: collapsed ? 0 : width + 8,
        opacity: collapsed ? 0 : 1,
      }}
      transition={
        resizing
          ? { duration: 0 }
          : prefersReduced
            ? { duration: 0.08 }
            : { type: "spring", stiffness: 380, damping: 36, mass: 0.8 }
      }
      className="h-full shrink-0 overflow-hidden flex items-stretch"
      aria-hidden={collapsed}
    >
      {/* 8px concentric gap drag handle between Main Canvas and AI Island */}
      <div
        onMouseDown={startResize}
        role="separator"
        aria-orientation="vertical"
        className="w-[8px] shrink-0 cursor-col-resize flex items-center justify-center group"
      >
        <div className="w-[2px] h-10 rounded-full bg-transparent group-hover:bg-[#D96B88]/45 transition-colors" />
      </div>

      {/* Right Floating White Island */}
      <section
        style={{ width }}
        className="h-full shrink-0 rounded-[18px] bg-white border border-[#F0DFE3] shadow-[var(--shadow-island)] flex flex-col justify-between overflow-hidden"
      >
        {/* Top Conversation Strip */}
        <div className="h-11 px-3.5 border-b border-[#EFE3E6] flex items-center justify-between shrink-0">
          <button
            type="button"
            className="h-7 px-2.5 rounded-full hover:bg-[#FBF1F3] flex items-center gap-1.5 text-[12.5px] font-medium text-[#2D2226] transition-colors"
          >
            <span>{t("aiPanel.history")}</span>
            <ChevronDown className="w-3.5 h-3.5 text-[#A8959B]" strokeWidth={1.6} />
          </button>

          <button
            type="button"
            title={t("aiPanel.newChat")}
            aria-label={t("aiPanel.newChat")}
            onClick={() => setNotice(false)}
            className="w-7 h-7 rounded-full hover:bg-[#FBF1F3] flex items-center justify-center text-[#7A686E] hover:text-[#2D2226] transition-colors"
          >
            <Plus className="w-4 h-4" strokeWidth={1.6} />
          </button>
        </div>

        {/* Center Minimal Shell Body */}
        <div className="flex-1 flex flex-col items-center justify-center px-6 text-center select-none">
          <div className="w-12 h-12 rounded-[14px] bg-[#FFF7F9] border border-[#F0DFE3] flex items-center justify-center mb-3">
            <svg viewBox="0 0 64 64" className="w-7 h-7" aria-hidden="true">
              <rect
                x="22"
                y="12"
                width="24"
                height="30"
                rx="7"
                transform="rotate(14 34 27)"
                fill="#E889A4"
                opacity="0.85"
              />
              <rect
                x="16"
                y="16"
                width="25"
                height="31"
                rx="7"
                transform="rotate(-10 28 31)"
                fill="#F7B2C4"
              />
              <rect
                x="19"
                y="20"
                width="26"
                height="28"
                rx="7"
                fill="#FFFFFF"
                stroke="#F0DFE3"
                strokeWidth="1.5"
              />
              <rect x="24" y="26" width="7" height="6" rx="2" fill="#FCE4EB" />
              <rect x="33" y="26" width="7" height="6" rx="2" fill="#D96B88" />
              <rect x="24" y="34" width="16" height="8" rx="2.5" fill="#F8EBF0" />
            </svg>
          </div>
          <div className="text-[13.5px] font-semibold text-[#2D2226] tracking-tight">
            {t("aiPanel.shellTitle")}
          </div>
          <p className="mt-1 text-[12px] text-[#7A686E] leading-relaxed max-w-[240px]">
            {notice ? t("aiPanel.pendingM3") : t("aiPanel.shellStatus")}
          </p>
          <button
            type="button"
            onClick={onOpenSettings}
            className="mt-3.5 h-7 px-3 rounded-full bg-[#FBF1F3] hover:bg-[#FCE8EE] text-[12px] font-medium text-[#2D2226] border border-[#F0DFE3] flex items-center gap-1.5 transition-colors"
          >
            <SlidersHorizontal
              className="w-3 h-3 text-[#D96B88]"
              strokeWidth={1.7}
            />
            <span>{t("aiPanel.openSettings")}</span>
          </button>
        </div>

        {/* Bottom Segmented Scope + Input Bar */}
        <div className="p-3 border-t border-[#EFE3E6] space-y-2.5 shrink-0 bg-white">
          <div className="flex items-center justify-center">
            <div className="inline-flex items-center p-0.5 rounded-full bg-[#FBF1F3] border border-[#F0DFE3]">
              <button
                type="button"
                onClick={() => setScope("page")}
                className={`px-3 py-1 rounded-full text-[11.5px] font-medium transition-all duration-150 ${
                  scope === "page"
                    ? "bg-white text-[#2D2226] shadow-[0_1px_4px_rgba(180,90,115,0.1)]"
                    : "text-[#7A686E] hover:text-[#2D2226]"
                }`}
              >
                {t("aiPanel.scopePage")}
              </button>
              <button
                type="button"
                onClick={() => setScope("global")}
                className={`px-3 py-1 rounded-full text-[11.5px] font-medium transition-all duration-150 ${
                  scope === "global"
                    ? "bg-white text-[#2D2226] shadow-[0_1px_4px_rgba(180,90,115,0.1)]"
                    : "text-[#7A686E] hover:text-[#2D2226]"
                }`}
              >
                {t("aiPanel.scopeGlobal")}
              </button>
            </div>
          </div>

          <form
            onSubmit={handleSubmit}
            className="rounded-[12px] border border-[#EFE3E6] focus-within:border-[#D96B88] bg-[#FFFDFD] p-2 transition-colors"
          >
            <textarea
              rows={2}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  if (draft.trim()) {
                    setNotice(true);
                    setDraft("");
                  }
                }
              }}
              placeholder={t("aiPanel.inputPlaceholder")}
              className="w-full resize-none bg-transparent text-[12.5px] text-[#2D2226] placeholder:text-[#A8959B] outline-none leading-relaxed"
            />
            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                title={t("aiPanel.attach")}
                aria-label={t("aiPanel.attach")}
                onClick={() => setNotice(true)}
                className="w-6 h-6 rounded-full hover:bg-[#FBF1F3] flex items-center justify-center text-[#7A686E] hover:text-[#2D2226] transition-colors"
              >
                <Paperclip className="w-3.5 h-3.5" strokeWidth={1.6} />
              </button>
              <button
                type="submit"
                aria-label={t("aiPanel.send")}
                disabled={!draft.trim()}
                className="w-6 h-6 rounded-full bg-[#D96B88] hover:bg-[#C75876] disabled:opacity-35 text-white flex items-center justify-center transition-colors"
              >
                <ArrowUp className="w-3.5 h-3.5" strokeWidth={2} />
              </button>
            </div>
          </form>
        </div>
      </section>
    </motion.div>
  );
}

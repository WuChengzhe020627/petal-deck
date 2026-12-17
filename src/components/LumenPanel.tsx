import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowUp,
  Check,
  ChevronDown,
  Paperclip,
  Plus,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { useI18n } from "@/i18n";
import type { SavedChatModel } from "@/types/workspace";
import { LumenMark } from "./LumenMark";
import { PetalTooltip } from "./ui/PetalTooltip";

interface LumenPanelProps {
  collapsed: boolean;
  width: number;
  chatModels: SavedChatModel[];
  activeChatModelId: string;
  hasApiKey: boolean;
  onWidthChange: (nextWidth: number) => void;
  onWidthCommit: (finalWidth: number) => void;
  onSelectChatModel: (id: string) => void;
  onOpenSettings: () => void;
}

export function LumenPanel({
  collapsed,
  width,
  chatModels,
  activeChatModelId,
  hasApiKey,
  onWidthChange,
  onWidthCommit,
  onSelectChatModel,
  onOpenSettings,
}: LumenPanelProps) {
  const { t } = useI18n();
  const prefersReduced = useReducedMotion();
  const [scope, setScope] = useState<"page" | "global">("page");
  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState(false);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [resizing, setResizing] = useState(false);
  const latestWidthRef = useRef(width);
  const modelPickerRef = useRef<HTMLDivElement>(null);

  const activeModel =
    chatModels.find((m) => m.id === activeChatModelId) ?? chatModels[0];

  useEffect(() => {
    latestWidthRef.current = width;
  }, [width]);

  useEffect(() => {
    if (!modelPickerOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        modelPickerRef.current &&
        !modelPickerRef.current.contains(e.target as Node)
      ) {
        setModelPickerOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [modelPickerOpen]);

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
            : { duration: 0.24, ease: [0.22, 1, 0.36, 1] }
      }
      className="h-full shrink-0 overflow-hidden flex items-stretch"
      aria-hidden={collapsed}
    >
      {/* 8px concentric gap drag handle between Main Canvas and Lumen Island */}
      <div
        onMouseDown={startResize}
        role="separator"
        aria-orientation="vertical"
        className="w-[8px] shrink-0 cursor-col-resize flex items-center justify-center group"
      >
        <div className="w-[2px] h-10 rounded-full bg-transparent group-hover:bg-[#D96B88]/45 transition-colors" />
      </div>

      {/* Right Floating Frosted White Island */}
      <section
        style={{ width }}
        className="h-full shrink-0 rounded-[20px] petal-island flex flex-col justify-between overflow-hidden"
      >
        {/* Top Conversation Strip */}
        <div className="shrink-0">
          <div className="h-11 px-3.5 flex items-center justify-between">
            <button
              type="button"
              className="h-7 px-2.5 rounded-full hover:bg-[#FBF1F3] flex items-center gap-1.5 text-[12.5px] font-medium text-[#2D2226] transition-colors"
            >
              <span>{t("lumen.history")}</span>
              <ChevronDown className="w-3.5 h-3.5 text-[#A8959B]" strokeWidth={1.6} />
            </button>

            <PetalTooltip label={t("lumen.newChat")}>
              <button
                type="button"
                aria-label={t("lumen.newChat")}
                onClick={() => setNotice(false)}
                className="w-7 h-7 rounded-full hover:bg-[#FBF1F3] flex items-center justify-center text-[#7A686E] hover:text-[#2D2226] transition-colors"
              >
                <Plus className="w-4 h-4" strokeWidth={1.6} />
              </button>
            </PetalTooltip>
          </div>
          <div className="petal-divider mx-4" />
        </div>

        {/* Center Minimal Shell Body */}
        <div className="flex-1 flex flex-col items-center justify-center px-6 text-center select-none">
          <LumenMark className="w-16 h-16 mb-3" />
          <div className="text-[14px] font-semibold text-[#2D2226] tracking-tight">
            {t("lumen.shellTitle")}
          </div>
          <p className="mt-1.5 text-[12px] text-[#7A686E] leading-relaxed max-w-[244px]">
            {notice
              ? t("lumen.pendingM3")
              : hasApiKey && activeModel
                ? t("lumen.shellReady", { model: activeModel.displayName })
                : t("lumen.shellStatus")}
          </p>
          <button
            type="button"
            onClick={onOpenSettings}
            className="mt-4 h-7 px-3.5 rounded-full bg-[#FBF1F3] hover:bg-[#FCE8EE] text-[12px] font-medium text-[#2D2226] border border-[#F0DFE3] flex items-center gap-1.5 transition-colors"
          >
            <SlidersHorizontal
              className="w-3 h-3 text-[#C2436B]"
              strokeWidth={1.7}
            />
            <span>{t("lumen.openSettings")}</span>
          </button>
        </div>

        {/* Bottom Inset Divider + Bouncy Segmented Scope + Input Bar */}
        <div className="shrink-0">
          <div className="petal-divider mx-4" />
          <div className="p-3 space-y-2.5">
            {/* Bouncy Spring Segmented Control */}
            <div className="flex items-center justify-center">
              <div className="relative inline-flex items-center p-0.5 rounded-full bg-[#FBF1F3] border border-[#EFE3E6]">
                {(["page", "global"] as const).map((option) => {
                  const active = scope === option;
                  return (
                    <button
                      key={option}
                      type="button"
                      onClick={() => setScope(option)}
                      className={`relative z-10 px-3 py-1 rounded-full text-[11.5px] font-medium transition-colors duration-150 ${
                        active
                          ? "text-[#2D2226]"
                          : "text-[#7A686E] hover:text-[#2D2226]"
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="lumen-scope-pill"
                          transition={
                            prefersReduced
                              ? { duration: 0.08 }
                              : {
                                  type: "spring",
                                  stiffness: 460,
                                  damping: 27,
                                  mass: 0.72,
                                }
                          }
                          className="absolute inset-0 rounded-full bg-white shadow-[0_1px_5px_rgba(180,90,115,0.12)]"
                        />
                      )}
                      <span className="relative z-10">
                        {option === "page"
                          ? t("lumen.scopePage")
                          : t("lumen.scopeGlobal")}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Unified Input Composer */}
            <form
              onSubmit={handleSubmit}
              className="rounded-[12px] border border-[#EFE3E6] focus-within:border-[#D96B88] bg-white/85 p-2.5 transition-colors"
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
                placeholder={t("lumen.inputPlaceholder")}
                className="w-full resize-none bg-transparent text-[12.5px] text-[#2D2226] placeholder:text-[#A8959B] outline-none leading-relaxed"
              />

              <div className="flex items-center justify-between pt-1.5 gap-2">
                {/* Morphing Inline Chat Model Switcher */}
                <div ref={modelPickerRef} className="relative min-w-0">
                  <PetalTooltip label={t("lumen.switchModel")} side="top">
                    <button
                      type="button"
                      onClick={() => setModelPickerOpen((prev) => !prev)}
                      className="h-6 px-2 rounded-full bg-[#FBF1F3] hover:bg-[#FCE8EE] border border-[#EFE3E6] flex items-center gap-1 text-[11px] font-medium text-[#7A686E] hover:text-[#2D2226] transition-colors max-w-[190px]"
                    >
                      <Sparkles
                        className="w-3 h-3 text-[#C2436B] shrink-0"
                        strokeWidth={1.7}
                      />
                      <span className="truncate">
                        {activeModel?.displayName ?? t("lumen.noModels")}
                      </span>
                      <ChevronDown
                        className="w-3 h-3 text-[#A8959B] shrink-0"
                        strokeWidth={1.7}
                      />
                    </button>
                  </PetalTooltip>

                  <AnimatePresence>
                    {modelPickerOpen && (
                      <motion.div
                        initial={
                          prefersReduced
                            ? { opacity: 0 }
                            : { opacity: 0, scale: 0.94, y: 6 }
                        }
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={
                          prefersReduced
                            ? { opacity: 0 }
                            : { opacity: 0, scale: 0.95, y: 4 }
                        }
                        transition={{
                          type: "spring",
                          stiffness: 450,
                          damping: 32,
                        }}
                        style={{ transformOrigin: "bottom left" }}
                        className="absolute left-0 bottom-8 w-64 rounded-[12px] bg-white/96 backdrop-blur-xl border border-[#F0DFE3] shadow-[var(--shadow-popover)] p-1.5 z-40"
                      >
                        <div className="max-h-48 petal-scroll space-y-0.5">
                          {chatModels.map((model) => {
                            const selected = model.id === activeModel?.id;
                            return (
                              <button
                                key={model.id}
                                type="button"
                                onClick={() => {
                                  onSelectChatModel(model.id);
                                  setModelPickerOpen(false);
                                }}
                                className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[8px] text-left transition-colors ${
                                  selected
                                    ? "bg-[#FCE8EE]/75 text-[#2D2226]"
                                    : "hover:bg-[#FBF1F3] text-[#2D2226]"
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="text-[12px] font-medium truncate">
                                    {model.displayName}
                                  </div>
                                  <div className="font-mono-petal text-[10.5px] text-[#7A686E] truncate">
                                    {model.modelId}
                                  </div>
                                </div>
                                {selected && (
                                  <Check
                                    className="w-3.5 h-3.5 text-[#D96B88] shrink-0"
                                    strokeWidth={2}
                                  />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <PetalTooltip label={t("lumen.attach")} side="top">
                    <button
                      type="button"
                      aria-label={t("lumen.attach")}
                      onClick={() => setNotice(true)}
                      className="w-6 h-6 rounded-full hover:bg-[#FBF1F3] flex items-center justify-center text-[#7A686E] hover:text-[#2D2226] transition-colors"
                    >
                      <Paperclip className="w-3.5 h-3.5" strokeWidth={1.6} />
                    </button>
                  </PetalTooltip>
                  <PetalTooltip label={t("lumen.send")} side="top">
                    <button
                      type="submit"
                      aria-label={t("lumen.send")}
                      disabled={!draft.trim()}
                      className="w-6 h-6 rounded-full bg-[#C2436B] hover:bg-[#AD355B] disabled:opacity-35 text-white flex items-center justify-center transition-colors"
                    >
                      <ArrowUp className="w-3.5 h-3.5" strokeWidth={2} />
                    </button>
                  </PetalTooltip>
                </div>
              </div>
            </form>
          </div>
        </div>
      </section>
    </motion.div>
  );
}

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowUp,
  Check,
  ChevronDown,
  Paperclip,
  Plus,
  SlidersHorizontal,
} from "lucide-react";
import { useDismissMenu } from "@/hooks/useDismissMenu";
import { useI18n } from "@/i18n";
import { railTransition, popoverMotion, selectionSpring } from "@/lib/motion";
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

  useDismissMenu(modelPickerOpen, modelPickerRef, setModelPickerOpen);

  useEffect(() => {
    if (collapsed) setModelPickerOpen(false);
  }, [collapsed]);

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
    // Keep the draft intact until chat is available.
    setNotice(true);
  };

  return (
    <motion.div
      initial={false}
      animate={{
        width: collapsed ? 0 : width + 8,
        opacity: collapsed ? 0 : 1,
      }}
      transition={resizing || prefersReduced ? { duration: 0 } : railTransition}
      inert={collapsed}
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
              className="h-7 px-2.5 rounded-full hover:bg-[#FBF1F3] flex items-center gap-1.5 text-[12.5px] font-medium text-(--ink-primary) transition-colors"
            >
              <span>{t("lumen.history")}</span>
              <ChevronDown className="w-3.5 h-3.5 text-(--ink-muted)" strokeWidth={1.6} />
            </button>

            <PetalTooltip label={t("lumen.newChat")}>
              <button
                type="button"
                aria-label={t("lumen.newChat")}
                onClick={() => setNotice(false)}
                className="w-7 h-7 rounded-full hover:bg-[#FBF1F3] flex items-center justify-center text-(--ink-secondary) hover:text-(--ink-primary) transition-colors"
              >
                <Plus className="w-4 h-4" strokeWidth={1.6} />
              </button>
            </PetalTooltip>
          </div>
          <div className="petal-divider mx-4" />
        </div>

        {/* Center Minimal Shell Body */}
        <div className="flex-1 flex flex-col items-center justify-center px-6 text-center select-none">
          <LumenMark className="w-14 h-14 mb-2.5" />
          <div className="font-display text-[23px] font-medium leading-7 text-(--ink-primary)">
            {t("lumen.shellTitle")}
          </div>
          <p key={notice ? "notice" : activeModel?.id} className="petal-reveal mt-1.5 text-[13px] text-(--ink-secondary) leading-relaxed max-w-[244px] text-balance [overflow-wrap:anywhere]">
            {notice
              ? t("lumen.pendingM3")
              : hasApiKey && activeModel
                ? t("lumen.shellReady", { model: activeModel.displayName })
                : t("lumen.shellStatus")}
          </p>
          <button
            type="button"
            onClick={onOpenSettings}
            className="mt-4 h-7 px-3.5 rounded-full bg-[#FBF1F3] hover:bg-[#FCE8EE] text-[12px] font-medium text-(--ink-primary) border border-(--card-border) flex items-center gap-1.5 transition-colors"
          >
            <SlidersHorizontal
              className="w-3 h-3 text-(--accent)"
              strokeWidth={1.7}
            />
            <span>{t("lumen.openSettings")}</span>
          </button>
        </div>

        {/* Bottom Inset Divider + Segmented Scope + Input Bar */}
        <div className="shrink-0">
          <div className="petal-divider mx-4" />
          <div className="p-3 space-y-2.5">
            {/* Spring Segmented Control */}
            <div className="flex items-center justify-center">
              <div className="relative isolate inline-flex items-center overflow-hidden p-0.5 rounded-full bg-(--accent-soft) border border-(--card-border)">
                {(["page", "global"] as const).map((option) => {
                  const active = scope === option;
                  return (
                    <button
                      key={option}
                      type="button"
                      onClick={() => setScope(option)}
                      aria-pressed={active}
                      className={`relative px-4 py-1 rounded-full text-[12px] font-medium transition-colors duration-150 ${
                        active
                          ? "text-(--ink-primary)"
                          : "text-(--ink-secondary) hover:text-(--ink-primary)"
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="lumen-scope-pill"
                          transition={prefersReduced ? { duration: 0 } : selectionSpring}
                          style={{ borderRadius: 999 }}
                          className="absolute inset-0 pointer-events-none bg-white shadow-(--shadow-active-pill)"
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
              className="petal-field rounded-[15px] p-2.5"
            >
              <textarea
                rows={2}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
                placeholder={t("lumen.inputPlaceholder")}
                className="petal-scroll w-full resize-none bg-transparent text-[13px] text-(--ink-primary) placeholder:text-(--ink-muted) outline-none leading-relaxed"
              />

              <div className="flex items-center justify-between pt-1.5 gap-2">
                {/* Morphing Inline Chat Model Switcher */}
                <div ref={modelPickerRef} className="relative min-w-0">
                  <PetalTooltip label={t("lumen.switchModel")} side="top">
                    <button
                      type="button"
                      aria-expanded={modelPickerOpen}
                      onClick={() => setModelPickerOpen((prev) => !prev)}
                      className="h-6 px-2.5 rounded-full bg-[#FBF1F3] hover:bg-[#FCE8EE] border border-[#EFE3E6] flex items-center gap-1 text-[11px] font-medium text-(--ink-secondary) hover:text-(--ink-primary) transition-colors max-w-[190px]"
                    >
                      <span key={activeModel?.id} className="petal-reveal truncate">
                        {activeModel?.displayName ?? t("lumen.noModels")}
                      </span>
                      <ChevronDown
                        className="w-3 h-3 text-(--ink-muted) shrink-0"
                        strokeWidth={1.7}
                      />
                    </button>
                  </PetalTooltip>

                  <AnimatePresence>
                    {modelPickerOpen && (
                      <motion.div
                        {...popoverMotion(prefersReduced, 3)}
                        style={{ transformOrigin: "bottom left" }}
                        className="absolute left-0 bottom-8 w-64 rounded-[14px] petal-popover p-1.5 z-40"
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
                                    ? "bg-[#FCE8EE]/75 text-(--ink-primary)"
                                    : "hover:bg-[#FBF1F3] text-(--ink-primary)"
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="text-[12px] font-medium truncate">
                                    {model.displayName}
                                  </div>
                                  <div className="font-mono-petal text-[10.5px] text-(--ink-secondary) truncate">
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
                      className="w-6 h-6 rounded-full hover:bg-[#FBF1F3] flex items-center justify-center text-(--ink-secondary) hover:text-(--ink-primary) transition-colors"
                    >
                      <Paperclip className="w-3.5 h-3.5" strokeWidth={1.6} />
                    </button>
                  </PetalTooltip>
                  <PetalTooltip label={t("lumen.send")} side="top">
                    <button
                      type="submit"
                      aria-label={t("lumen.send")}
                      disabled={!draft.trim()}
                      className="w-6 h-6 rounded-full bg-(--accent) hover:bg-(--accent-hover) disabled:opacity-35 text-white flex items-center justify-center transition-colors"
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

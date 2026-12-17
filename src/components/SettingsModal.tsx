import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  FolderOpen,
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import { useI18n } from "@/i18n";
import { isTauriRuntime, type HostPlatform } from "@/lib/platform";
import { openDataFolder } from "@/lib/storage";
import type {
  AppConfig,
  CloseBehavior,
  OpenRouterModelOption,
  SavedChatModel,
} from "@/types/workspace";
import { MorphingModelPicker } from "./ui/MorphingModelPicker";
import { PetalTooltip } from "./ui/PetalTooltip";

interface SettingsModalProps {
  open: boolean;
  hostPlatform: HostPlatform;
  config: AppConfig;
  dataDir: string;
  onClose: () => void;
  onUpdateConfig: (next: AppConfig) => void;
}

function cleanDisplayName(rawName: string, modelId: string): string {
  const withoutVendor = rawName.includes(":")
    ? rawName.split(":").slice(1).join(":").trim()
    : rawName.trim();
  return withoutVendor || modelId.split("/").pop() || modelId;
}

export function SettingsModal({
  open,
  hostPlatform,
  config,
  dataDir,
  onClose,
  onUpdateConfig,
}: SettingsModalProps) {
  const { t } = useI18n();
  const prefersReduced = useReducedMotion();
  const [showKey, setShowKey] = useState(false);
  const [confirmDeleteModelId, setConfirmDeleteModelId] = useState<
    string | null
  >(null);
  const [editingModelId, setEditingModelId] = useState<string | null>(null);
  const [editingNameDraft, setEditingNameDraft] = useState("");
  const [pendingEmbedding, setPendingEmbedding] =
    useState<OpenRouterModelOption | null>(null);
  const [folderExpanded, setFolderExpanded] = useState(false);

  useEffect(() => {
    if (!open) return;
    setConfirmDeleteModelId(null);
    setEditingModelId(null);
    setEditingNameDraft("");
    setPendingEmbedding(null);
    setFolderExpanded(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const handleAddChatModel = (option: OpenRouterModelOption) => {
    const existing = config.chatModels.find((m) => m.modelId === option.id);
    if (existing) {
      onUpdateConfig({
        ...config,
        activeChatModelId: existing.id,
        llmModel: existing.modelId,
      });
      return;
    }
    const created: SavedChatModel = {
      id: `model-${crypto.randomUUID().slice(0, 8)}`,
      displayName: cleanDisplayName(option.name, option.id),
      modelId: option.id,
    };
    onUpdateConfig({
      ...config,
      chatModels: [...config.chatModels, created],
      activeChatModelId: created.id,
      llmModel: created.modelId,
    });
  };

  const handleRenameModel = (id: string, displayName: string) => {
    onUpdateConfig({
      ...config,
      chatModels: config.chatModels.map((m) =>
        m.id === id ? { ...m, displayName } : m,
      ),
    });
  };

  const commitModelRename = (id: string) => {
    const trimmed = editingNameDraft.trim();
    if (trimmed) {
      handleRenameModel(id, trimmed);
    }
    setEditingModelId(null);
  };

  const handleRemoveModel = (id: string) => {
    if (config.chatModels.length <= 1) return;
    const remaining = config.chatModels.filter((m) => m.id !== id);
    const nextActive =
      config.activeChatModelId === id
        ? remaining[0]
        : remaining.find((m) => m.id === config.activeChatModelId) ??
          remaining[0];
    onUpdateConfig({
      ...config,
      chatModels: remaining,
      activeChatModelId: nextActive?.id ?? "",
      llmModel: nextActive?.modelId ?? config.llmModel,
    });
    setConfirmDeleteModelId(null);
  };

  const handleSelectEmbedding = (option: OpenRouterModelOption) => {
    if (option.id === config.embeddingModel) return;
    setPendingEmbedding(option);
  };

  const confirmEmbeddingSwitch = () => {
    if (!pendingEmbedding) return;
    onUpdateConfig({
      ...config,
      embeddingModel: pendingEmbedding.id,
    });
    setPendingEmbedding(null);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-start justify-center pt-[8vh] bg-[#261E24]/22 backdrop-blur-[3px] p-4 overflow-y-auto"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            layout
            initial={
              prefersReduced
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.96, y: 10 }
            }
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={
              prefersReduced
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.97, y: 6 }
            }
            transition={{
              layout: { duration: prefersReduced ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] },
              default: { type: "spring", stiffness: 420, damping: 32 },
            }}
            className="w-full max-w-[540px] flex flex-col max-h-[84vh] rounded-[20px] bg-white/97 backdrop-blur-xl border border-[#EBE0E4] shadow-[0_24px_64px_rgba(46,8,27,0.18)] overflow-hidden pb-2"
          >
            {/* Modal Header */}
            <div className="px-5 py-3.5 flex items-center justify-between shrink-0">
              <h2 className="text-[15.5px] font-semibold text-[#272127]">
                {t("settings.title")}
              </h2>
              <PetalTooltip label={t("settings.close")}>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={t("settings.close")}
                  className="w-7 h-7 rounded-full hover:bg-[#FBECF0] flex items-center justify-center text-[#716770] hover:text-[#272127] transition-colors"
                >
                  <X className="w-4 h-4" strokeWidth={1.6} />
                </button>
              </PetalTooltip>
            </div>

            <div className="petal-divider mx-5" />

            {/* Modal Body */}
            <div className="flex-1 min-h-0 px-5 pt-4 pb-6 space-y-5 petal-scroll">
              {/* Top Section: Lumen Settings */}
              <div className="space-y-4">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9A8A92]">
                  {t("settings.sectionLumen")}
                </div>

                {/* OpenRouter API Key */}
                <div className="space-y-1.5">
                  <label className="block text-[12.5px] font-medium text-[#272127]">
                    {t("settings.apiKeyLabel")}
                  </label>
                  <div className="flex items-center gap-1.5 h-9 px-3 rounded-[10px] border border-[#EBE0E4] focus-within:border-[#C2436B] bg-[#FFFDFD] transition-colors">
                    <input
                      type={showKey ? "text" : "password"}
                      value={config.openrouterApiKey}
                      onChange={(e) =>
                        onUpdateConfig({
                          ...config,
                          openrouterApiKey: e.target.value,
                        })
                      }
                      placeholder={t("settings.apiKeyPlaceholder")}
                      className="w-full bg-transparent text-[12px] font-mono-petal text-[#272127] placeholder:text-[#9A8A92] outline-none"
                    />
                    <PetalTooltip
                      label={
                        showKey ? t("settings.hideKey") : t("settings.showKey")
                      }
                    >
                      <button
                        type="button"
                        onClick={() => setShowKey((prev) => !prev)}
                        className="text-[#716770] hover:text-[#272127] p-1"
                      >
                        {showKey ? (
                          <EyeOff className="w-3.5 h-3.5" strokeWidth={1.6} />
                        ) : (
                          <Eye className="w-3.5 h-3.5" strokeWidth={1.6} />
                        )}
                      </button>
                    </PetalTooltip>
                  </div>
                </div>

                {/* Grouped Chat Models List + Downward Model Picker */}
                <div className="space-y-2">
                  <div className="text-[12.5px] font-medium text-[#272127]">
                    {t("settings.chatModelsLabel")}
                  </div>

                  <div className="rounded-[14px] border border-[#EBE0E4] bg-[#FFFDFD] p-1.5">
                    {config.chatModels.map((model, index) => {
                      const isActive = model.id === config.activeChatModelId;
                      const prevIsActive =
                        config.chatModels[index - 1]?.id ===
                        config.activeChatModelId;
                      const isConfirming = confirmDeleteModelId === model.id;
                      const isEditing = editingModelId === model.id;
                      return (
                        <div key={model.id}>
                          {index > 0 && (
                            <div
                              className={`petal-divider mx-3 my-0.5 transition-opacity duration-150 ${
                                isActive || prevIsActive
                                  ? "opacity-0"
                                  : "opacity-100"
                              }`}
                            />
                          )}
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() => {
                              if (isEditing) return;
                              setConfirmDeleteModelId(null);
                              onUpdateConfig({
                                ...config,
                                activeChatModelId: model.id,
                                llmModel: model.modelId,
                              });
                            }}
                            onKeyDown={(e) => {
                              if (isEditing) return;
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                setConfirmDeleteModelId(null);
                                onUpdateConfig({
                                  ...config,
                                  activeChatModelId: model.id,
                                  llmModel: model.modelId,
                                });
                              }
                            }}
                            className={`relative group flex items-center justify-between gap-2 px-2.5 py-2 rounded-[10px] cursor-pointer outline-none transition-colors ${
                              isActive
                                ? ""
                                : "hover:bg-[#FFF7F9]"
                            }`}
                          >
                            {isActive && (
                              <motion.span
                                layoutId="settings-active-chat-model-pill"
                                transition={
                                  prefersReduced
                                    ? { duration: 0.08 }
                                    : {
                                        type: "spring",
                                        stiffness: 430,
                                        damping: 24,
                                        mass: 0.72,
                                      }
                                }
                                className="absolute inset-0 rounded-[10px] bg-[#FEF1F5] border border-[#F3CCD9]/85 shadow-[0_1px_6px_rgba(194,67,107,0.08)] pointer-events-none"
                              />
                            )}

                            <div className="relative z-10 flex items-center gap-2.5 min-w-0 flex-1">
                              <span
                                className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                                  isActive
                                    ? "border-[#C2436B] bg-white"
                                    : "border-[#D4BCC4] group-hover:border-[#C2436B] bg-white"
                                }`}
                              >
                                {isActive && (
                                  <motion.span
                                    layoutId="settings-active-chat-model-dot"
                                    transition={
                                      prefersReduced
                                        ? { duration: 0.08 }
                                        : {
                                            type: "spring",
                                            stiffness: 460,
                                            damping: 24,
                                          }
                                    }
                                    className="w-2 h-2 rounded-full bg-[#C2436B]"
                                  />
                                )}
                              </span>

                              <div className="min-w-0 flex-1">
                                {isEditing ? (
                                  <input
                                    autoFocus
                                    type="text"
                                    value={editingNameDraft}
                                    onChange={(e) =>
                                      setEditingNameDraft(e.target.value)
                                    }
                                    onClick={(e) => e.stopPropagation()}
                                    onKeyDown={(e) => {
                                      e.stopPropagation();
                                      if (e.key === "Enter") {
                                        e.preventDefault();
                                        commitModelRename(model.id);
                                      } else if (e.key === "Escape") {
                                        e.preventDefault();
                                        setEditingModelId(null);
                                      }
                                    }}
                                    onBlur={() => commitModelRename(model.id)}
                                    placeholder={t(
                                      "settings.displayNamePlaceholder",
                                    )}
                                    className="w-full rounded-[6px] border border-[#C2436B] bg-white px-1.5 py-0.5 text-[12.5px] font-medium text-[#272127] outline-none"
                                  />
                                ) : (
                                  <div
                                    className={`text-[12.5px] font-medium truncate ${
                                      isActive
                                        ? "text-[#A83258]"
                                        : "text-[#272127]"
                                    }`}
                                  >
                                    {model.displayName}
                                  </div>
                                )}
                                <div className="font-mono-petal text-[10.5px] text-[#716770] truncate">
                                  {model.modelId}
                                </div>
                              </div>
                            </div>

                            <div className="relative z-10 flex items-center gap-0.5 shrink-0">
                              {isConfirming ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setConfirmDeleteModelId(null);
                                    }}
                                    className="px-2 py-0.5 rounded-[6px] text-[11px] text-[#716770] hover:bg-white"
                                  >
                                    {t("settings.cancel")}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleRemoveModel(model.id);
                                    }}
                                    className="px-2 py-0.5 rounded-[6px] text-[11px] font-medium bg-[#D1435B] text-white hover:opacity-90"
                                  >
                                    {t("settings.confirmDeleteModel")}
                                  </button>
                                </>
                              ) : isEditing ? (
                                <PetalTooltip label={t("settings.saveName")}>
                                  <button
                                    type="button"
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      commitModelRename(model.id);
                                    }}
                                    aria-label={t("settings.saveName")}
                                    className="w-6 h-6 rounded-[7px] flex items-center justify-center text-[#C2436B] bg-white border border-[#F3CCD9] hover:bg-[#FEF1F5]"
                                  >
                                    <Check
                                      className="w-3.5 h-3.5"
                                      strokeWidth={2}
                                    />
                                  </button>
                                </PetalTooltip>
                              ) : (
                                <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity duration-150">
                                  <PetalTooltip label={t("settings.renameModel")}>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setConfirmDeleteModelId(null);
                                        setEditingModelId(model.id);
                                        setEditingNameDraft(model.displayName);
                                      }}
                                      aria-label={t("settings.renameModel")}
                                      className="w-6 h-6 rounded-[7px] flex items-center justify-center text-[#9A8A92] hover:text-[#272127] hover:bg-white/95 transition-colors"
                                    >
                                      <Pencil
                                        className="w-3.5 h-3.5"
                                        strokeWidth={1.6}
                                      />
                                    </button>
                                  </PetalTooltip>
                                  {config.chatModels.length > 1 ? (
                                    <PetalTooltip
                                      label={t("settings.deleteModel")}
                                    >
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setEditingModelId(null);
                                          setConfirmDeleteModelId(model.id);
                                        }}
                                        aria-label={t("settings.deleteModel")}
                                        className="w-6 h-6 rounded-[7px] flex items-center justify-center text-[#9A8A92] hover:text-[#D1435B] hover:bg-[#FFF0F3] transition-colors"
                                      >
                                        <Trash2
                                          className="w-3.5 h-3.5"
                                          strokeWidth={1.6}
                                        />
                                      </button>
                                    </PetalTooltip>
                                  ) : (
                                    <span
                                      className="w-6 h-6 inline-block"
                                      aria-hidden="true"
                                    />
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <MorphingModelPicker
                    mode="chat"
                    apiKey={config.openrouterApiKey}
                    triggerLabel={t("settings.addChatModel")}
                    existingIds={config.chatModels.map((m) => m.modelId)}
                    onSelect={handleAddChatModel}
                  />
                </div>

                {/* Embedding Model Single Select + Re-index Safeguard */}
                <div className="space-y-1.5">
                  <label className="block text-[12.5px] font-medium text-[#272127]">
                    {t("settings.embeddingModelLabel")}
                  </label>
                  <MorphingModelPicker
                    mode="embedding"
                    apiKey={config.openrouterApiKey}
                    triggerLabel={config.embeddingModel}
                    selectedId={config.embeddingModel}
                    onSelect={handleSelectEmbedding}
                  />

                  <AnimatePresence initial={false}>
                    {pendingEmbedding && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{
                          duration: prefersReduced ? 0 : 0.2,
                          ease: [0.22, 1, 0.36, 1],
                        }}
                        className="overflow-hidden"
                      >
                        <div className="pt-1.5">
                          <div className="rounded-[10px] bg-[#FEF1F5] border border-[#F3CCD9] p-2.5 flex items-start justify-between gap-3">
                            <div className="flex items-start gap-2 min-w-0">
                              <AlertTriangle
                                className="w-4 h-4 text-[#C2436B] shrink-0 mt-0.5"
                                strokeWidth={1.7}
                              />
                              <div className="text-[11.5px] text-[#272127] leading-snug">
                                <div className="font-medium">
                                  {t("settings.embeddingWarnTitle")}
                                </div>
                                <div className="text-[#716770] mt-0.5">
                                  {t("settings.embeddingWarnDesc")}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => setPendingEmbedding(null)}
                                className="px-2 py-1 rounded-[7px] text-[11px] text-[#716770] hover:bg-white"
                              >
                                {t("settings.cancel")}
                              </button>
                              <button
                                type="button"
                                onClick={confirmEmbeddingSwitch}
                                className="px-2.5 py-1 rounded-[7px] text-[11px] font-medium bg-[#C2436B] text-white hover:bg-[#AD355B]"
                              >
                                {t("settings.confirmSwitch")}
                              </button>
                            </div>
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>

              <div className="petal-divider mx-1" />

              {/* Bottom Compact System Row (Zero space-y gap above collapsible drawer so exit never double-jumps) */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  {/* Language */}
                  <div className="flex items-center gap-2">
                    <span className="text-[12px] text-[#716770]">
                      {t("settings.languageLabel")}
                    </span>
                    <span className="h-7 px-2.5 rounded-full bg-[#FBECF0] border border-[#EBE0E4] text-[12px] font-medium text-[#272127] inline-flex items-center">
                      {t("settings.languageEnglish")}
                    </span>
                  </div>

                  {/* Windows Close Action */}
                  {hostPlatform !== "macos" && (
                    <div className="flex items-center gap-2">
                      <span className="text-[12px] text-[#716770]">
                        {t("settings.closeActionLabel")}
                      </span>
                      <div className="relative inline-flex items-center p-0.5 rounded-full bg-[#FBECF0] border border-[#EBE0E4]">
                        {(["ask", "minimize", "quit"] as CloseBehavior[]).map(
                          (mode) => {
                            const active = config.closeBehavior === mode;
                            const labelKey =
                              mode === "ask"
                                ? "settings.closeAsk"
                                : mode === "minimize"
                                  ? "settings.closeMinimize"
                                  : "settings.closeQuit";
                            return (
                              <button
                                key={mode}
                                type="button"
                                onClick={() =>
                                  onUpdateConfig({
                                    ...config,
                                    closeBehavior: mode,
                                  })
                                }
                                className={`relative z-10 px-2 py-0.5 rounded-full text-[11px] font-medium transition-colors ${
                                  active ? "text-[#272127]" : "text-[#716770]"
                                }`}
                              >
                                {active && (
                                  <motion.span
                                    layoutId="settings-close-behavior-pill"
                                    transition={{
                                      type: "spring",
                                      stiffness: 460,
                                      damping: 26,
                                    }}
                                    className="absolute inset-0 rounded-full bg-white shadow-[0_1px_4px_rgba(160,75,102,0.12)]"
                                  />
                                )}
                                <span className="relative z-10">{t(labelKey)}</span>
                              </button>
                            );
                          },
                        )}
                      </div>
                    </div>
                  )}

                  {/* Collapsible Local Data Folder Trigger */}
                  <button
                    type="button"
                    onClick={() => setFolderExpanded((prev) => !prev)}
                    className="h-7 px-2.5 rounded-full bg-[#FFFDFD] hover:bg-[#FBECF0] border border-[#EBE0E4] text-[12px] font-medium text-[#272127] inline-flex items-center gap-1.5 transition-colors"
                  >
                    <FolderOpen
                      className="w-3.5 h-3.5 text-[#C2436B]"
                      strokeWidth={1.6}
                    />
                    <span>{t("settings.dataFolderLabel")}</span>
                    <motion.span
                      animate={{ rotate: folderExpanded ? 180 : 0 }}
                      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                      className="inline-flex"
                    >
                      <ChevronDown
                        className="w-3.5 h-3.5 text-[#9A8A92]"
                        strokeWidth={1.6}
                      />
                    </motion.span>
                  </button>
                </div>

                {/* Smoothly Expanding Local Folder & Saved Notice (single fluid height transition) */}
                <AnimatePresence initial={false}>
                  {folderExpanded && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{
                        duration: prefersReduced ? 0 : 0.22,
                        ease: [0.22, 1, 0.36, 1],
                      }}
                      className="overflow-hidden"
                    >
                      <div className="pt-3 space-y-2">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 min-w-0 px-2.5 py-1.5 rounded-[8px] bg-[#FAF3F5] border border-[#EBE0E4] font-mono-petal text-[11px] text-[#716770] truncate">
                            {dataDir}
                          </div>
                          {isTauriRuntime() && (
                            <button
                              type="button"
                              onClick={() => void openDataFolder(dataDir)}
                              className="h-7 px-2.5 rounded-[8px] border border-[#EBE0E4] hover:bg-[#FBECF0] text-[12px] font-medium text-[#272127] inline-flex items-center gap-1.5 shrink-0 transition-colors"
                            >
                              <FolderOpen
                                className="w-3.5 h-3.5 text-[#C2436B]"
                                strokeWidth={1.6}
                              />
                              <span>{t("settings.openDataFolder")}</span>
                            </button>
                          )}
                        </div>
                        <div className="text-[11px] text-[#9A8A92]">
                          {t("settings.savedNotice")}
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import { flushSync } from "react-dom";
import "./SettingsModal.css";
import { useI18n } from "@/i18n";
import { panelSpring, selectionSpring } from "@/lib/motion";
import { embeddingModelName } from "@/lib/openrouter";
import { isTauriRuntime, type HostPlatform } from "@/lib/platform";
import { VaultSettings, type VaultProps } from "./VaultSettings";
import type {
  AppConfig,
  CloseBehavior,
  OpenRouterModelOption,
  SavedChatModel,
} from "@/types/workspace";
import { MorphingModelPicker } from "./ui/MorphingModelPicker";
import { PetalTooltip } from "./ui/PetalTooltip";

interface SettingsModalProps extends VaultProps {
  open: boolean;
  hostPlatform: HostPlatform;
  config: AppConfig;
  onClose: () => void;
  onUpdateConfig: (next: AppConfig) => void;
}

function cleanDisplayName(rawName: string, modelId: string): string {
  const withoutVendor = rawName.includes(":")
    ? rawName.split(":").slice(1).join(":").trim()
    : rawName.trim();
  return withoutVendor || modelId.split("/").pop() || modelId;
}

// Follow a drawer's expanding edge only when it would be clipped by the modal.
function revealOnExpand(drawer: HTMLDivElement | null) {
  const body = drawer?.closest(".petal-scroll");
  if (!drawer || !(body instanceof HTMLElement)) return;
  let previousHeight = 0;
  const observer = new ResizeObserver(([entry]) => {
    const { height } = entry.contentRect;
    if (height > previousHeight) {
      const overflow =
        drawer.getBoundingClientRect().bottom +
        12 -
        body.getBoundingClientRect().bottom;
      if (overflow > 0) body.scrollTop += Math.ceil(overflow);
    }
    previousHeight = height;
  });
  observer.observe(drawer);
  return () => observer.disconnect();
}

export function SettingsModal({
  open,
  hostPlatform,
  config,
  onClose: dismiss,
  onUpdateConfig,
  ...vaultProps
}: SettingsModalProps) {
  const { t } = useI18n();
  const onClose = useCallback(() => {
    if (!vaultProps.busy) dismiss();
  }, [dismiss, vaultProps.busy]);
  const prefersReduced = useReducedMotion();
  const dialogRef = useRef<HTMLDivElement>(null);
  const renameButtonRef = useRef<HTMLButtonElement>(null);
  const [picker, setPicker] = useState<"chat" | "embedding" | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [confirmDeleteModelId, setConfirmDeleteModelId] = useState<
    string | null
  >(null);
  const [editingModelId, setEditingModelId] = useState<string | null>(null);
  const [editingNameDraft, setEditingNameDraft] = useState("");
  const [pendingEmbedding, setPendingEmbedding] =
    useState<OpenRouterModelOption | null>(null);
  const [folderExpanded, setFolderExpanded] = useState(false);

  // A snapshot transition preserves the mounted editors, scroll positions and
  // unsent Lumen draft. Read the most recent settings in its deferred callback.
  const latest = useRef(config);
  useLayoutEffect(() => { latest.current = config; }, [config]);
  function chooseLanguage(locale: string) {
    if (locale === config.locale) return;
    const apply = () => onUpdateConfig({ ...latest.current, locale });
    if (prefersReduced) return apply();
    if (document.startViewTransition) {
      document.startViewTransition(() => flushSync(apply));
    } else {
      apply();
      document.getElementById("root")?.animate([{ opacity: 0.8 }, { opacity: 1 }], {
        duration: 180, easing: "ease-out",
      });
    }
  }

  useLayoutEffect(() => {
    if (!open) return;
    const trigger = document.activeElement;
    dialogRef.current?.focus({ preventScroll: true });
    setPicker(null);
    setShowKey(false);
    setConfirmDeleteModelId(null);
    setEditingModelId(null);
    setEditingNameDraft("");
    setPendingEmbedding(null);
    setFolderExpanded(false);
    return () => {
      if (trigger instanceof HTMLElement)
        trigger.focus({ preventScroll: true });
    };
  }, [open]);

  // Keep Escape in sync with the dialog's inert state on the first frame after a vault operation.
  useLayoutEffect(() => {
    if (!open) return;
    const handleDialogKey = (event: KeyboardEvent) => {
      const dialog = dialogRef.current;
      if (
        !dialog ||
        event.defaultPrevented ||
        event.isComposing ||
        event.keyCode === 229
      )
        return;
      // Removing an inline editor or confirmation can temporarily return focus to body.
      const unowned = event.target === document.body;
      if (!unowned && !dialog.contains(event.target as Node)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        if (picker) setPicker(null);
        else if (confirmDeleteModelId) setConfirmDeleteModelId(null);
        else if (pendingEmbedding) setPendingEmbedding(null);
        else onClose();
      }
      if (event.key !== "Tab") return;
      const controls = dialog.querySelectorAll<HTMLElement>(
        "button:not(:disabled, [tabindex='-1'], [inert] *), input:not(:disabled, [inert] *)",
      );
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (
        event.shiftKey &&
        (unowned || event.target === dialog || event.target === first)
      ) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && (unowned || event.target === last)) {
        event.preventDefault();
        first?.focus();
      }
    };
    window.addEventListener("keydown", handleDialogKey);
    return () => window.removeEventListener("keydown", handleDialogKey);
  }, [open, picker, confirmDeleteModelId, pendingEmbedding, onClose]);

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

  const commitModelRename = (model: SavedChatModel) => {
    const trimmed = editingNameDraft.trim();
    if (trimmed && trimmed !== model.displayName) {
      handleRenameModel(model.id, trimmed);
    }
    setEditingModelId(null);
  };

  const handleRemoveModel = (id: string) => {
    if (config.chatModels.length <= 1) return;
    const remaining = config.chatModels.filter((m) => m.id !== id);
    const nextActive =
      config.activeChatModelId === id
        ? remaining[0]
        : (remaining.find((m) => m.id === config.activeChatModelId) ??
          remaining[0]);
    onUpdateConfig({
      ...config,
      chatModels: remaining,
      activeChatModelId: nextActive?.id ?? "",
      llmModel: nextActive?.modelId ?? config.llmModel,
    });
    setConfirmDeleteModelId(null);
  };

  const handleSelectEmbedding = (option: OpenRouterModelOption) => {
    setPendingEmbedding(option.id === config.embeddingModel ? null : option);
  };

  const saveEmbedding = (id: string, name: string) => {
    onUpdateConfig({
      ...config,
      embeddingModel: id,
      embeddingModelNames: { ...config.embeddingModelNames, [id]: name },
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
          transition={{ duration: prefersReduced ? 0 : 0.16 }}
          className="fixed inset-0 z-50 flex items-start justify-center pt-[8vh] px-4 bg-[#231C20]/20 backdrop-blur-[5px]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            ref={dialogRef}
            inert={vaultProps.busy}
            aria-busy={vaultProps.busy}
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-title"
            tabIndex={-1}
            onClickCapture={(event) => {
              if (
                event.target instanceof Element &&
                !event.target.closest("[data-model-picker]")
              ) {
                setPicker(null);
              }
            }}
            initial={
              prefersReduced
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.985, y: 8 }
            }
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{
              opacity: 0,
              scale: prefersReduced ? 1 : 0.99,
              y: prefersReduced ? 0 : 4,
              transition: { duration: prefersReduced ? 0 : 0.15 },
            }}
            transition={prefersReduced ? { duration: 0 } : { ...panelSpring, opacity: { duration: 0.16 } }}
            className="w-full max-w-[600px] flex flex-col max-h-[87vh] rounded-[20px] bg-[#FCF9FA] border border-white/90 shadow-[0_20px_56px_rgba(68,25,45,0.15),0_2px_8px_rgba(68,25,45,0.07)] overflow-hidden pb-2 outline-none"
          >
            {/* Match the body's stable gutter on classic and overlay scrollbars. */}
            <div
              className="petal-scroll [scrollbar-gutter:stable_both-edges] px-4 shrink-0"
              style={{ overflowY: "scroll" }}
            >
              <div className="h-14 flex items-center justify-between">
                <h2
                  id="settings-title"
                  className="font-display text-[24px] leading-7 font-medium tracking-[-0.025em] text-(--ink-primary)"
                >
                  {t("settings.title")}
                </h2>
                <PetalTooltip label={t("settings.close")}>
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label={t("settings.close")}
                    className="w-7 h-7 rounded-full bg-(--card-tint-rose) hover:bg-(--accent-soft) flex items-center justify-center text-(--ink-secondary) hover:text-(--ink-primary) transition-colors"
                  >
                    <X className="w-4 h-4" strokeWidth={1.5} />
                  </button>
                </PetalTooltip>
              </div>

            </div>

            {/* Modal Body */}
            <motion.div
              layoutScroll
              style={{ overflowY: "scroll" }}
              className="min-h-0 px-4 pt-0.5 pb-3 space-y-4 petal-scroll [scrollbar-gutter:stable_both-edges] [overflow-anchor:none] overscroll-contain"
            >
              <section className="petal-settings-group">
                <h3>{t("settings.sectionLumen")}</h3>
                <div className="petal-settings-card">
                  {/* OpenRouter API Key */}
                  <div className="petal-settings-key">
                    <label htmlFor="settings-api-key">{t("settings.apiKeyLabel")}</label>
                    <div className="petal-field min-w-0 flex items-center gap-1.5 h-9 pl-3 pr-2 rounded-[11px]">
                      <input
                        id="settings-api-key"
                        type={showKey ? "text" : "password"}
                        autoComplete="off"
                        spellCheck={false}
                        value={config.openrouterApiKey}
                        onChange={(e) =>
                          onUpdateConfig({
                            ...config,
                            openrouterApiKey: e.target.value,
                          })
                        }
                        placeholder={t("settings.apiKeyPlaceholder")}
                        className="flex-1 min-w-0 bg-transparent text-[13px] text-(--ink-primary) placeholder:text-(--ink-muted) outline-none"
                      />
                      <PetalTooltip
                        label={
                          showKey ? t("settings.hideKey") : t("settings.showKey")
                        }
                      >
                        <button
                          type="button"
                          aria-label={
                            showKey
                              ? t("settings.hideKey")
                              : t("settings.showKey")
                          }
                          onClick={() => setShowKey((prev) => !prev)}
                          className="text-(--ink-secondary) hover:text-(--ink-primary) p-1"
                        >
                          {showKey ? (
                            <EyeOff className="w-3.5 h-3.5" strokeWidth={1.5} />
                          ) : (
                            <Eye className="w-3.5 h-3.5" strokeWidth={1.5} />
                          )}
                        </button>
                      </PetalTooltip>
                    </div>
                    <ConnectionTest apiKey={config.openrouterApiKey} />
                  </div>

                  {/* Grouped Chat Models List + Downward Model Picker */}
                  <div className="space-y-1.5">
                    <div className="text-[13px] leading-[18px] font-medium text-(--ink-primary)">
                      {t("settings.chatModelsLabel")}
                    </div>

                    <div className="overflow-hidden -mx-1">
                      <AnimatePresence initial={false}>
                        {config.chatModels.map((model, index) => {
                          const isActive = model.id === config.activeChatModelId;
                          const prevIsActive =
                            config.chatModels[index - 1]?.id ===
                            config.activeChatModelId;
                          const isConfirming = confirmDeleteModelId === model.id;
                          const isEditing = editingModelId === model.id;
                          const renameLabel = isEditing
                            ? t("settings.saveName")
                            : t("settings.renameModel");
                          return (
                            <motion.div
                              key={model.id}
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: "auto", opacity: 1 }}
                              exit={{
                                height: 0,
                                opacity: 0,
                                pointerEvents: "none",
                              }}
                              transition={{
                                duration: prefersReduced ? 0 : 0.2,
                                ease: [0.22, 1, 0.36, 1],
                              }}
                              className="flow-root"
                            >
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
                                onBlur={(event) => {
                                  if (
                                    isEditing &&
                                    !event.currentTarget.contains(
                                      event.relatedTarget,
                                    )
                                  ) {
                                    commitModelRename(model);
                                  }
                                }}
                                onKeyDown={(event) => {
                                  if (
                                    !isEditing ||
                                    event.nativeEvent.isComposing ||
                                    event.keyCode === 229 ||
                                    (event.key !== "Enter" &&
                                      event.key !== "Escape")
                                  )
                                    return;
                                  event.stopPropagation();
                                  event.preventDefault();
                                  if (event.key === "Enter")
                                    commitModelRename(model);
                                  else setEditingModelId(null);
                                  renameButtonRef.current?.focus({
                                    preventScroll: true,
                                  });
                                }}
                                className={`relative group flex items-center gap-2 h-12 px-2.5 rounded-[10px] transition-colors ${
                                  isActive ? "" : "hover:bg-(--card-tint-rose)"
                                }`}
                              >
                                {isActive && (
                                  <motion.span
                                    layoutId="settings-active-chat-model-pill"
                                    transition={
                                      prefersReduced
                                        ? { duration: 0 }
                                        : selectionSpring
                                    }
                                    className="absolute inset-0 rounded-[10px] bg-(--accent-soft) border border-(--accent)/12 pointer-events-none"
                                  />
                                )}

                                {!isEditing && (
                                  <button
                                    type="button"
                                    aria-label={model.displayName}
                                    aria-pressed={isActive}
                                    className="absolute inset-0 rounded-[10px] cursor-pointer"
                                    onClick={() => {
                                      setConfirmDeleteModelId(null);
                                      onUpdateConfig({
                                        ...config,
                                        activeChatModelId: model.id,
                                        llmModel: model.modelId,
                                      });
                                    }}
                                  />
                                )}
                                <div className="relative z-10 flex items-center gap-2.5 min-w-0 flex-1 pointer-events-none">
                                  <span
                                    className={`w-4 h-4 rounded-full border bg-white flex items-center justify-center shrink-0 transition-colors ${
                                      isActive
                                        ? "border-(--accent)"
                                        : "border-[#D4BCC4] group-hover:border-(--accent)"
                                    }`}
                                  >
                                    {/* The selection slides between rows. Each dot stays inside its own ring. */}
                                    <motion.span
                                      initial={false}
                                      animate={{ scale: isActive ? 1 : 0 }}
                                      transition={
                                        prefersReduced
                                          ? { duration: 0 }
                                          : selectionSpring
                                      }
                                      className="w-2 h-2 rounded-full bg-(--accent)"
                                    />
                                  </span>

                                  <div className="min-w-0 flex-1">
                                    {/* Only the name lifts. The ID and radio stay on their original baselines. */}
                                    <div
                                      data-editing={isEditing}
                                      className={`petal-name-line h-[18px] text-[13px] leading-[18px] font-medium transition-[translate,color] duration-150 ease-out ${
                                        isEditing
                                          ? "-translate-y-px text-(--ink-primary)"
                                          : isActive
                                            ? "text-(--accent-hover)"
                                            : "text-(--ink-primary)"
                                      }`}
                                    >
                                      {isEditing ? (
                                        <input
                                          autoFocus
                                          type="text"
                                          value={editingNameDraft}
                                          onFocus={(event) =>
                                            event.currentTarget.select()
                                          }
                                          onChange={(event) =>
                                            setEditingNameDraft(
                                              event.target.value,
                                            )
                                          }
                                          placeholder={t(
                                            "settings.displayNamePlaceholder",
                                          )}
                                          aria-label={t(
                                            "settings.displayNamePlaceholder",
                                          )}
                                          className="pointer-events-auto block h-full w-full appearance-none bg-transparent outline-none"
                                        />
                                      ) : (
                                        <div className="truncate">
                                          {model.displayName}
                                        </div>
                                      )}
                                    </div>
                                    <div className="petal-model-id truncate">
                                      {model.modelId}
                                    </div>
                                  </div>
                                </div>

                                <div className="relative z-10 flex items-center gap-0.5 shrink-0">
                                  {isConfirming ? (
                                    <div className="petal-reveal flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setConfirmDeleteModelId(null);
                                        }}
                                        className="px-2 py-0.5 rounded-[6px] text-[11px] text-(--ink-secondary) hover:bg-white"
                                      >
                                        {t("settings.cancel")}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          handleRemoveModel(model.id);
                                        }}
                                        className="px-2 py-0.5 rounded-[6px] text-[11px] font-medium bg-(--danger) text-white hover:opacity-90"
                                      >
                                        {t("settings.confirmDeleteModel")}
                                      </button>
                                    </div>
                                  ) : (
                                    <div
                                      className={`flex items-center transition-opacity duration-150 ${
                                        isEditing
                                          ? "opacity-100"
                                          : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
                                      }`}
                                    >
                                      <PetalTooltip label={renameLabel}>
                                        <button
                                          ref={isEditing ? renameButtonRef : null}
                                          type="button"
                                          onMouseDown={(event) => {
                                            if (isEditing) event.preventDefault();
                                          }}
                                          onClick={() => {
                                            if (isEditing) {
                                              commitModelRename(model);
                                              return;
                                            }
                                            setConfirmDeleteModelId(null);
                                            setEditingModelId(model.id);
                                            setEditingNameDraft(
                                              model.displayName,
                                            );
                                          }}
                                          aria-label={renameLabel}
                                          className={`relative w-6 h-6 rounded-[7px] grid place-items-center border transition-colors ${
                                            isEditing
                                              ? "text-(--accent) bg-white border-(--accent)/20 hover:bg-(--accent-soft)"
                                              : "text-(--ink-muted) border-transparent hover:text-(--ink-primary) hover:bg-white/95"
                                          }`}
                                        >
                                          <Pencil
                                            className={`col-start-1 row-start-1 w-3.5 h-3.5 transition-[scale,opacity] duration-150 ${isEditing ? "scale-75 opacity-0" : "scale-100 opacity-100"}`}
                                            strokeWidth={1.5}
                                          />
                                          <Check
                                            className={`col-start-1 row-start-1 w-3.5 h-3.5 transition-[scale,opacity] duration-150 ${isEditing ? "scale-100 opacity-100" : "scale-75 opacity-0"}`}
                                            strokeWidth={1.5}
                                          />
                                        </button>
                                      </PetalTooltip>
                                      <div
                                        inert={isEditing}
                                        className={`flex justify-end overflow-hidden transition-[width,opacity] duration-200 ease-out ${
                                          isEditing
                                            ? "w-0 opacity-0"
                                            : "w-[26px] opacity-100"
                                        }`}
                                      >
                                        {config.chatModels.length > 1 && (
                                          <PetalTooltip
                                            label={t("settings.deleteModel")}
                                          >
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setEditingModelId(null);
                                                setConfirmDeleteModelId(model.id);
                                              }}
                                              aria-label={t(
                                                "settings.deleteModel",
                                              )}
                                              className="w-6 h-6 rounded-[7px] flex items-center justify-center text-(--ink-muted) hover:text-(--danger) hover:bg-[#FFF0F3] transition-colors"
                                            >
                                              <Trash2
                                                className="w-3.5 h-3.5"
                                                strokeWidth={1.5}
                                              />
                                            </button>
                                          </PetalTooltip>
                                        )}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </motion.div>
                          );
                        })}
                      </AnimatePresence>
                    </div>

                    <MorphingModelPicker
                      mode="chat"
                      ref={revealOnExpand}
                      open={picker === "chat"}
                      onOpenChange={(next) => setPicker(next ? "chat" : null)}
                      apiKey={config.openrouterApiKey}
                      triggerLabel={t("settings.addChatModel")}
                      existingIds={config.chatModels.map((m) => m.modelId)}
                      onSelect={handleAddChatModel}
                    />
                  </div>

                  {/* Embedding Model Single Select + Re-index Safeguard */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="embedding-trigger"
                      className="block text-[13px] leading-[18px] font-medium text-(--ink-primary)"
                    >
                      {t("settings.embeddingModelLabel")}
                    </label>
                    <MorphingModelPicker
                      mode="embedding"
                      ref={revealOnExpand}
                      open={picker === "embedding"}
                      onOpenChange={(next) => {
                        if (next) setPendingEmbedding(null);
                        setPicker(next ? "embedding" : null);
                      }}
                      apiKey={config.openrouterApiKey}
                      triggerLabel={
                        pendingEmbedding?.name ??
                        config.embeddingModelNames[config.embeddingModel] ??
                        embeddingModelName(config.embeddingModel)
                      }
                      savedNames={config.embeddingModelNames}
                      onRename={
                        pendingEmbedding
                          ? undefined
                          : (name) => saveEmbedding(config.embeddingModel, name)
                      }
                      selectedId={config.embeddingModel}
                      onSelect={handleSelectEmbedding}
                    />
                    {isTauriRuntime() && (
                      <button type="button" role="switch" aria-checked={config.semanticSearch}
                        aria-label={t("settings.semantic")}
                        onClick={() => onUpdateConfig({ ...config, semanticSearch: !config.semanticSearch })}
                        className="flex items-center w-full gap-4 rounded-[9px] pt-1.5 pb-0.5 text-left">
                        <span className="flex-1">
                          <span className="block text-[13px] font-medium">{t("settings.semantic")}</span>
                          <span className="block text-[12px] leading-[17px] min-h-[34px] text-(--ink-secondary)">{t("settings.semanticInfo")}</span>
                        </span>
                        <span className={`rounded-full w-8 p-0.5 shrink-0 transition-colors ${config.semanticSearch ? "bg-(--accent)" : "bg-[#CFC6CA]"}`}>
                          <span className={`block size-4 rounded-full bg-white transition-transform ${config.semanticSearch ? "translate-x-3" : ""}`} />
                        </span>
                      </button>
                    )}

                    <AnimatePresence initial={false}>
                      {pendingEmbedding && (
                        <motion.div
                          ref={revealOnExpand}
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: "auto" }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{
                            duration: prefersReduced ? 0 : 0.2,
                            ease: [0.22, 1, 0.36, 1],
                          }}
                          className="overflow-hidden"
                        >
                          <div
                            role="alert"
                            className="rounded-[10px] bg-(--accent-soft) border border-(--accent)/15 p-2.5 flex items-start justify-between gap-3"
                          >
                            <div className="flex items-start gap-2 min-w-0">
                              <AlertTriangle
                                className="w-4 h-4 text-(--accent) shrink-0 mt-0.5"
                                strokeWidth={1.5}
                              />
                              <div className="text-[12px] text-(--ink-primary) leading-snug">
                                <div className="font-medium">
                                  {t("settings.embeddingWarnTitle")}
                                </div>
                                <div className="text-(--ink-secondary) mt-0.5">
                                  {t("settings.embeddingWarnDesc")}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => setPendingEmbedding(null)}
                                className="px-2 py-1 rounded-[7px] text-[11px] text-(--ink-secondary) hover:bg-white"
                              >
                                {t("settings.cancel")}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  saveEmbedding(
                                    pendingEmbedding.id,
                                    pendingEmbedding.name,
                                  )
                                }
                                className="px-2.5 py-1 rounded-[7px] text-[11px] font-medium bg-(--accent) text-white hover:bg-(--accent-hover)"
                              >
                                {t("settings.confirmSwitch")}
                              </button>
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </section>

              <section className="petal-settings-group">
                <h3>{t("settings.sectionSystem")}</h3>
                <div className="petal-settings-card">
                  {/* Language */}
                  <div className="petal-settings-line">
                    <span>
                      {t("settings.languageLabel")}
                    </span>
                    <div
                      role="group"
                      aria-label={t("settings.languageLabel")}
                      className="petal-language petal-settings-segments"
                    >
                      {(["en", "zh-CN"] as const).map((locale) => {
                        const active = (config.locale === "zh-CN" ? "zh-CN" : "en") === locale;
                        return (
                          <button
                            key={locale}
                            type="button"
                            lang={locale}
                            aria-pressed={active}
                            disabled={vaultProps.busy}
                            className={`relative px-2 h-[22px] rounded-full whitespace-nowrap transition-colors ${
                              active ? "text-(--ink-primary)" : "text-(--ink-secondary)"
                            }`}
                            onClick={() => chooseLanguage(locale)}
                          >
                            {active && (
                              <motion.span
                                layoutId="settings-language-pill"
                                transition={prefersReduced ? { duration: 0 } : selectionSpring}
                                style={{ borderRadius: 999 }}
                                className="absolute inset-0 pointer-events-none bg-white shadow-(--shadow-active-pill)"
                              />
                            )}
                            <span className="relative">
                              {t(locale === "en" ? "settings.languageEnglish" : "settings.languageChinese")}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Windows Close Action */}
                  {hostPlatform !== "macos" && (
                    <div className="petal-settings-line">
                      <span>
                        {t("settings.closeActionLabel")}
                      </span>
                      <div className="petal-settings-segments petal-close-choice" role="group" aria-label={t("settings.closeActionLabel")}>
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
                                aria-pressed={active}
                                type="button"
                                onClick={() =>
                                  onUpdateConfig({
                                    ...config,
                                    closeBehavior: mode,
                                  })
                                }
                                className={`relative px-2 h-[22px] rounded-full text-[11.5px] font-medium transition-colors ${
                                  active
                                    ? "text-(--ink-primary)"
                                    : "text-(--ink-secondary)"
                                }`}
                              >
                                {active && (
                                  <motion.span
                                    layoutId="settings-close-behavior-pill"
                                    transition={
                                      prefersReduced
                                        ? { duration: 0 }
                                        : selectionSpring
                                    }
                                    style={{ borderRadius: 999 }}
                                    className="absolute inset-0 pointer-events-none bg-white shadow-(--shadow-active-pill)"
                                  />
                                )}
                                <span className="relative z-10">
                                  {t(labelKey)}
                                </span>
                              </button>
                            );
                          },
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </section>

              <section className="petal-settings-group">
                <h3>{t("settings.sectionStorage")}</h3>
                <div className="petal-settings-card">
                  <button
                    type="button"
                    aria-label={t("settings.dataFolderLabel")}
                    aria-expanded={folderExpanded}
                    onClick={() => setFolderExpanded((prev) => !prev)}
                    className="petal-settings-line w-full group"
                  >
                    <span>{t("settings.dataFolderLabel")}</span>
                    <span className="petal-storage-disclosure">
                      {t(folderExpanded ? "settings.collapseStorage" : "settings.expandStorage")}
                      <ChevronDown className="size-3.5" strokeWidth={1.5} />
                    </span>
                  </button>
                  <AnimatePresence initial={false}>
                    {folderExpanded && (
                      <motion.div
                        ref={revealOnExpand}
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{
                          duration: prefersReduced ? 0 : 0.22,
                          ease: [0.22, 1, 0.36, 1],
                        }}
                        className="petal-storage-drawer overflow-hidden"
                      >
                        <VaultSettings
                          {...vaultProps}
                          onRefresh={(snapshot, restore) => {
                            if (restore) {
                              setShowKey(false);
                              setPendingEmbedding(null);
                              setEditingModelId(null);
                              setConfirmDeleteModelId(null);
                            }
                            vaultProps.onRefresh(snapshot, restore);
                          }}
                        />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </section>
            </motion.div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}


function ConnectionTest({ apiKey }: { apiKey: string }) {
  const { t } = useI18n();
  const [result, setResult] = useState<"testing" | "connected" | "invalidKey" | "unavailable">();
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    setResult(undefined);
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [apiKey]);

  async function test() {
    const controller = new AbortController();
    request.current = controller;
    setResult("testing");
    const timeout = window.setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch("https://openrouter.ai/api/v1/key", {
        headers: { Authorization: `Bearer ${apiKey.trim()}` },
        signal: controller.signal,
        cache: "no-store",
        redirect: "error",
      });
      const valid = response.ok && (await response.json()).data;
      if (!controller.signal.aborted) setResult(valid ? "connected" :
        [401, 403].includes(response.status) ? "invalidKey" : "unavailable");
    } catch {
      if (request.current === controller) setResult("unavailable");
    } finally {
      window.clearTimeout(timeout);
    }
  }

  return (
    <div className="petal-connection">
      {result && <span role="status" className={result === "invalidKey" || result === "unavailable" ? "text-(--danger)" : "text-(--ink-secondary)"}>{t(`settings.${result}`)}</span>}
      <button
        type="button"
        disabled={!apiKey.trim() || result === "testing"}
        onClick={() => void test()}
        className="h-9 w-full rounded-[10px] border border-(--card-border) text-(--accent) hover:bg-(--accent-soft) disabled:text-(--ink-muted) disabled:opacity-70 transition-colors"
      >
        {t("settings.test")}
      </button>
    </div>
  );
}

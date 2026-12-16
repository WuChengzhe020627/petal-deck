import { useEffect, useState } from "react";
import { Eye, EyeOff, FolderOpen, RotateCcw, X } from "lucide-react";
import { useI18n } from "@/i18n";
import { isTauriRuntime } from "@/lib/platform";
import { openDataFolder } from "@/lib/storage";
import type { AppConfig } from "@/types/workspace";

interface SettingsModalProps {
  open: boolean;
  config: AppConfig;
  dataDir: string;
  onClose: () => void;
  onUpdateConfig: (next: AppConfig) => void;
  onRestoreSample: () => void;
}

const CHAT_MODEL_PRESETS = [
  "google/gemini-2.5-flash",
  "anthropic/claude-sonnet-4",
  "openai/gpt-4o-mini",
];

const EMBEDDING_MODEL_PRESETS = [
  "openai/text-embedding-3-small",
  "qwen/qwen3-embedding-8b",
];

export function SettingsModal({
  open,
  config,
  dataDir,
  onClose,
  onUpdateConfig,
  onRestoreSample,
}: SettingsModalProps) {
  const { t } = useI18n();
  const [showKey, setShowKey] = useState(false);
  const [restored, setRestored] = useState(false);

  useEffect(() => {
    if (!open) return;
    setRestored(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#2D2226]/20 backdrop-blur-[2px] p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[500px] rounded-[18px] bg-white border border-[#F0DFE3] shadow-[0_24px_60px_rgba(110,45,65,0.18)] overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#EFE3E6] flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-[#2D2226]">
            {t("settings.title")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("settings.close")}
            className="w-7 h-7 rounded-full hover:bg-[#FBF1F3] flex items-center justify-center text-[#7A686E] hover:text-[#2D2226] transition-colors"
          >
            <X className="w-4 h-4" strokeWidth={1.6} />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 space-y-5 max-h-[75vh] overflow-y-auto petal-scroll">
          {/* Workspace & Storage */}
          <div className="space-y-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#A8959B]">
              {t("settings.sectionWorkspace")}
            </div>

            <div className="flex items-center justify-between gap-3 py-1">
              <span className="text-[13px] text-[#2D2226]">
                {t("settings.localeLabel")}
              </span>
              <span className="h-7 px-3 rounded-full bg-[#FBF1F3] border border-[#F0DFE3] text-[12px] font-medium text-[#2D2226] inline-flex items-center">
                {t("settings.localeEnglish")}
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] text-[#2D2226]">
                  {t("settings.dataFolderLabel")}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onRestoreSample();
                      setRestored(true);
                    }}
                    className="h-7 px-2.5 rounded-[8px] border border-[#EFE3E6] hover:bg-[#FBF1F3] text-[12px] text-[#2D2226] inline-flex items-center gap-1.5 transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-[#7A686E]" strokeWidth={1.6} />
                    <span>
                      {restored
                        ? t("settings.restoreDone")
                        : t("settings.restoreSample")}
                    </span>
                  </button>
                  {isTauriRuntime() && (
                    <button
                      type="button"
                      onClick={() => openDataFolder(dataDir)}
                      className="h-7 px-2.5 rounded-[8px] border border-[#EFE3E6] hover:bg-[#FBF1F3] text-[12px] text-[#2D2226] inline-flex items-center gap-1.5 transition-colors"
                    >
                      <FolderOpen
                        className="w-3.5 h-3.5 text-[#D96B88]"
                        strokeWidth={1.6}
                      />
                      <span>{t("settings.openDataFolder")}</span>
                    </button>
                  )}
                </div>
              </div>
              <div className="px-2.5 py-1.5 rounded-[8px] bg-[#FAF3F5] border border-[#EFE3E6] font-mono-petal text-[11.5px] text-[#7A686E] truncate">
                {dataDir}
              </div>
            </div>
          </div>

          {/* OpenRouter */}
          <div className="pt-4 border-t border-[#EFE3E6] space-y-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#A8959B]">
              {t("settings.sectionOpenRouter")}
            </div>

            <div className="space-y-1">
              <label className="block text-[12.5px] font-medium text-[#2D2226]">
                {t("settings.apiKeyLabel")}
              </label>
              <div className="flex items-center gap-1.5 h-8 px-2.5 rounded-[8px] border border-[#EFE3E6] focus-within:border-[#D96B88] bg-white">
                <input
                  type={showKey ? "text" : "password"}
                  value={config.openrouterApiKey}
                  onChange={(e) =>
                    onUpdateConfig({ ...config, openrouterApiKey: e.target.value })
                  }
                  placeholder={t("settings.apiKeyPlaceholder")}
                  className="w-full bg-transparent text-[12.5px] font-mono-petal text-[#2D2226] placeholder:text-[#A8959B] outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((prev) => !prev)}
                  aria-label={showKey ? t("settings.hideKey") : t("settings.showKey")}
                  className="text-[#7A686E] hover:text-[#2D2226] p-1"
                >
                  {showKey ? (
                    <EyeOff className="w-3.5 h-3.5" strokeWidth={1.6} />
                  ) : (
                    <Eye className="w-3.5 h-3.5" strokeWidth={1.6} />
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-[12.5px] font-medium text-[#2D2226]">
                {t("settings.chatModelLabel")}
              </label>
              <input
                type="text"
                list="petal-chat-models"
                value={config.llmModel}
                onChange={(e) =>
                  onUpdateConfig({ ...config, llmModel: e.target.value })
                }
                placeholder={t("settings.customModelPlaceholder")}
                className="w-full h-8 px-2.5 rounded-[8px] border border-[#EFE3E6] focus:border-[#D96B88] font-mono-petal text-[12px] text-[#2D2226] outline-none"
              />
              <datalist id="petal-chat-models">
                {CHAT_MODEL_PRESETS.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>

            <div className="space-y-1">
              <label className="block text-[12.5px] font-medium text-[#2D2226]">
                {t("settings.embeddingModelLabel")}
              </label>
              <input
                type="text"
                list="petal-embedding-models"
                value={config.embeddingModel}
                onChange={(e) =>
                  onUpdateConfig({ ...config, embeddingModel: e.target.value })
                }
                placeholder={t("settings.customModelPlaceholder")}
                className="w-full h-8 px-2.5 rounded-[8px] border border-[#EFE3E6] focus:border-[#D96B88] font-mono-petal text-[12px] text-[#2D2226] outline-none"
              />
              <datalist id="petal-embedding-models">
                {EMBEDDING_MODEL_PRESETS.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>

            <div className="text-[11px] text-[#A8959B]">
              {t("settings.savedHint")}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

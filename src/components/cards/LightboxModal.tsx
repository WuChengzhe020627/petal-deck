import { useEffect } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useI18n } from "@/i18n";
import { resolveMediaSrc } from "@/lib/storage";
import type { MediaItem } from "@/types/workspace";

interface LightboxModalProps {
  items: MediaItem[];
  activeIndex: number | null;
  onClose: () => void;
  onNavigate: (nextIndex: number) => void;
}

export function LightboxModal({
  items,
  activeIndex,
  onClose,
  onNavigate,
}: LightboxModalProps) {
  const { t } = useI18n();

  useEffect(() => {
    if (activeIndex === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft" && items.length > 1) {
        onNavigate((activeIndex - 1 + items.length) % items.length);
      }
      if (e.key === "ArrowRight" && items.length > 1) {
        onNavigate((activeIndex + 1) % items.length);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeIndex, items.length, onClose, onNavigate]);

  if (activeIndex === null || !items[activeIndex]) return null;
  const active = items[activeIndex];
  const src = resolveMediaSrc(active);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#2D2226]/55 backdrop-blur-[4px] p-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative max-w-4xl w-full rounded-[18px] bg-white border border-[#F0DFE3] shadow-[0_28px_70px_rgba(35,15,22,0.35)] overflow-hidden">
        <div className="h-11 px-4 border-b border-[#EFE3E6] flex items-center justify-between bg-[#FFFDFD]">
          <span className="text-[13px] font-medium text-[#2D2226] truncate pr-4">
            {active.name}
          </span>
          <div className="flex items-center gap-1.5">
            {items.length > 1 && (
              <>
                <span className="text-[11.5px] font-mono-petal text-[#7A686E] mr-1">
                  {activeIndex + 1} / {items.length}
                </span>
                <button
                  type="button"
                  aria-label={t("mediaCard.previewPrev")}
                  onClick={() =>
                    onNavigate((activeIndex - 1 + items.length) % items.length)
                  }
                  className="w-7 h-7 rounded-full hover:bg-[#FBF1F3] flex items-center justify-center text-[#7A686E] hover:text-[#2D2226]"
                >
                  <ChevronLeft className="w-4 h-4" strokeWidth={1.7} />
                </button>
                <button
                  type="button"
                  aria-label={t("mediaCard.previewNext")}
                  onClick={() => onNavigate((activeIndex + 1) % items.length)}
                  className="w-7 h-7 rounded-full hover:bg-[#FBF1F3] flex items-center justify-center text-[#7A686E] hover:text-[#2D2226]"
                >
                  <ChevronRight className="w-4 h-4" strokeWidth={1.7} />
                </button>
              </>
            )}
            <button
              type="button"
              aria-label={t("mediaCard.closePreview")}
              onClick={onClose}
              className="w-7 h-7 rounded-full hover:bg-[#FBF1F3] flex items-center justify-center text-[#7A686E] hover:text-[#2D2226]"
            >
              <X className="w-4 h-4" strokeWidth={1.7} />
            </button>
          </div>
        </div>

        <div className="bg-[#FAF3F5] flex items-center justify-center p-5 max-h-[76vh]">
          {src ? (
            <img
              src={src}
              alt={active.name}
              className="max-h-[68vh] max-w-full object-contain rounded-[10px] shadow-sm"
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}

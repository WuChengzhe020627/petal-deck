import { useRef, useState } from "react";
import {
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import { useI18n } from "@/i18n";
import {
  deleteStoredAsset,
  openVaultFile,
  resolveMediaSrc,
  storeMediaFile,
} from "@/lib/storage";
import type { MediaCardData, MediaItem } from "@/types/workspace";
import { PetalTooltip } from "../ui/PetalTooltip";

interface MediaCardProps {
  spaceId: string;
  pageId: string;
  cardId: string;
  data: MediaCardData;
  editMode: boolean;
  onChange: (next: MediaCardData) => void;
  onOpenLightbox: (images: MediaItem[], index: number) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isImageItem(item: MediaItem): boolean {
  return item.mimeType.startsWith("image/");
}

export function MediaCard({
  spaceId,
  pageId,
  cardId,
  data,
  editMode,
  onChange,
  onOpenLightbox,
}: MediaCardProps) {
  const { t } = useI18n();
  const [dragActive, setDragActive] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const images = data.items.filter(isImageItem);
  const documents = data.items.filter((item) => !isImageItem(item));

  const ingestFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const added: MediaItem[] = [];
    for (const file of Array.from(fileList)) {
      const saved = await storeMediaFile({
        spaceId,
        pageId,
        cardId,
        file,
      });
      added.push(saved);
    }
    onChange({ items: [...data.items, ...added] });
  };

  const removeItem = async (item: MediaItem) => {
    await deleteStoredAsset(item.assetId);
    onChange({ items: data.items.filter((x) => x.id !== item.id) });
  };

  return (
    <div
      onDragOver={(e) => {
        if (!editMode) return;
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={(e) => {
        if (!editMode) return;
        e.preventDefault();
        setDragActive(false);
        void ingestFiles(e.dataTransfer.files);
      }}
      className={`h-full flex flex-col rounded-[8px] transition-colors ${
        dragActive
          ? "bg-[#FCE8EE]/50 ring-1.5 ring-dashed ring-[#D96B88]"
          : ""
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          void ingestFiles(e.target.files);
          e.target.value = "";
        }}
      />

      <div className="flex-1 petal-scroll space-y-2.5 pr-0.5">
        {/* Image Gallery Grid */}
        {images.length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            {images.map((img, idx) => {
              const src = resolveMediaSrc(img);
              return (
                <div
                  key={img.id}
                  className="group/img relative aspect-[4/3] rounded-[10px] overflow-hidden border border-[#EFE3E6] bg-[#FAF3F5]"
                >
                  <button
                    type="button"
                    onClick={() => onOpenLightbox(images, idx)}
                    className="w-full h-full block focus:outline-none"
                  >
                    {src ? (
                      <img
                        src={src}
                        alt={img.name}
                        className="w-full h-full object-cover transition-transform duration-200 group-hover/img:scale-[1.03]"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[#A8959B]">
                        <ImageIcon className="w-5 h-5" strokeWidth={1.5} />
                      </div>
                    )}
                  </button>
                  {editMode && (
                    <PetalTooltip label={t("mediaCard.removeFile")}>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void removeItem(img);
                        }}
                        className="opacity-0 group-hover/img:opacity-100 absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-white/92 border border-[#EFE3E6] text-[#7A686E] hover:text-[#D1435B] flex items-center justify-center shadow-sm transition-opacity"
                      >
                        <Trash2 className="w-3 h-3" strokeWidth={1.7} />
                      </button>
                    </PetalTooltip>
                  )}
                  <div className="opacity-0 group-hover/img:opacity-100 transition-opacity pointer-events-none absolute inset-x-0 bottom-0 px-2 py-1 bg-gradient-to-t from-[#2D2226]/55 to-transparent text-[10.5px] text-white truncate">
                    {img.name}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Document Rows */}
        {documents.length > 0 && (
          <div className="space-y-1">
            {documents.map((doc) => {
              const isSheet = /\.(xlsx|xls|csv|tsv)$/i.test(doc.name);
              const DocIcon = isSheet ? FileSpreadsheet : FileText;
              return (
                <div
                  key={doc.id}
                  className="group/doc flex items-center justify-between gap-2 px-2.5 py-2 rounded-[9px] bg-white/85 hover:bg-white border border-[#EFE3E6] transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => void openVaultFile(doc)}
                    className="flex items-center gap-2 min-w-0 flex-1 text-left"
                  >
                    <div className="w-6 h-6 rounded-[6px] bg-[#FCE8EE] text-[#D96B88] flex items-center justify-center shrink-0">
                      <DocIcon className="w-3.5 h-3.5" strokeWidth={1.6} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[12.5px] font-medium text-[#2D2226] truncate">
                        {doc.name}
                      </div>
                    </div>
                    <span className="text-[11px] font-mono-petal text-[#7A686E] shrink-0">
                      {formatBytes(doc.sizeBytes)}
                    </span>
                  </button>

                  <div className="flex items-center gap-0.5 opacity-0 group-hover/doc:opacity-100 transition-opacity shrink-0">
                    <PetalTooltip label={t("mediaCard.openFile")}>
                      <button
                        type="button"
                        onClick={() => void openVaultFile(doc)}
                        className="w-6 h-6 rounded-[6px] flex items-center justify-center text-[#7A686E] hover:bg-[#FBF1F3] hover:text-[#2D2226]"
                      >
                        <ExternalLink className="w-3 h-3" strokeWidth={1.6} />
                      </button>
                    </PetalTooltip>
                    {editMode && (
                      <PetalTooltip label={t("mediaCard.removeFile")}>
                        <button
                          type="button"
                          onClick={() => void removeItem(doc)}
                          className="w-6 h-6 rounded-[6px] flex items-center justify-center text-[#7A686E] hover:bg-[#FBF1F3] hover:text-[#D1435B]"
                        >
                          <Trash2 className="w-3 h-3" strokeWidth={1.6} />
                        </button>
                      </PetalTooltip>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Minimal Empty State */}
        {data.items.length === 0 &&
          (editMode ? (
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="w-full h-36 rounded-[10px] border border-dashed border-[#DFC7CE] hover:border-[#D96B88] bg-white/55 hover:bg-white/85 flex flex-col items-center justify-center gap-1.5 text-center transition-colors px-4"
            >
              <Upload className="w-4 h-4 text-[#D96B88]" strokeWidth={1.6} />
              <span className="text-[12.5px] font-medium text-[#2D2226]">
                {t("mediaCard.dropZone")}
              </span>
              <span className="text-[11px] text-[#A8959B]">
                {t("mediaCard.emptyVault")}
              </span>
            </button>
          ) : (
            <div className="w-full h-28 flex items-center justify-center text-[12px] text-[#A8959B]">
              {t("mediaCard.emptyVault")}
            </div>
          ))}
      </div>

      {editMode && data.items.length > 0 && (
        <div className="pt-2 flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="h-6 px-2 rounded-[6px] text-[11.5px] font-medium text-[#7A686E] hover:text-[#2D2226] hover:bg-[#FBF1F3] inline-flex items-center gap-1 transition-colors"
          >
            <Plus className="w-3 h-3 text-[#D96B88]" strokeWidth={1.9} />
            <span>{t("mediaCard.browse")}</span>
          </button>
          <span className="text-[10.5px] text-[#A8959B]">
            {t("mediaCard.dropZone")}
          </span>
        </div>
      )}
    </div>
  );
}

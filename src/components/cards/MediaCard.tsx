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
      className={`h-full flex flex-col rounded-[10px] transition-colors ${
        dragActive
          ? "bg-[#FEF1F5]/70 ring-1.5 ring-dashed ring-[#C2436B]"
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

      <div className="flex-1 petal-scroll space-y-3 pr-0.5">
        {/* Clean Image Gallery Grid (Caption neatly below thumbnail, zero dark overlay bar) */}
        {images.length > 0 && (
          <div className="grid grid-cols-2 gap-3 pt-0.5">
            {images.map((img, idx) => {
              const src = resolveMediaSrc(img);
              return (
                <div key={img.id} className="group/img min-w-0">
                  <div className="relative aspect-[16/10] rounded-[10px] overflow-hidden border border-[#EBE0E4] bg-[#FAF3F5]">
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
                        <div className="w-full h-full flex items-center justify-center text-[#9A8A92]">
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
                          className="opacity-0 group-hover/img:opacity-100 absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-white/92 border border-[#EBE0E4] text-[#716770] hover:text-[#D1435B] flex items-center justify-center shadow-sm transition-opacity"
                        >
                          <Trash2 className="w-3 h-3" strokeWidth={1.7} />
                        </button>
                      </PetalTooltip>
                    )}
                  </div>
                  <div className="mt-1.5 text-[11.5px] text-[#716770] truncate">
                    {img.name}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {images.length > 0 && documents.length > 0 && (
          <div className="petal-divider" />
        )}

        {/* De-boxified Document Rows */}
        {documents.length > 0 && (
          <div className="divide-y divide-[#EFE6E9]">
            {documents.map((doc) => {
              const isSheet = /\.(xlsx|xls|csv|tsv)$/i.test(doc.name);
              const DocIcon = isSheet ? FileSpreadsheet : FileText;
              return (
                <div
                  key={doc.id}
                  className="group/doc flex items-center justify-between gap-2 py-2 first:pt-0.5 last:pb-0.5"
                >
                  <button
                    type="button"
                    onClick={() => void openVaultFile(doc)}
                    className="flex items-center gap-2 min-w-0 flex-1 text-left group-hover/doc:text-[#C2436B] transition-colors"
                  >
                    <DocIcon
                      className="w-4 h-4 text-[#9A8A92] group-hover/doc:text-[#C2436B] shrink-0 transition-colors"
                      strokeWidth={1.6}
                    />
                    <span className="text-[12.5px] font-medium text-[#272127] group-hover/doc:text-[#A83258] truncate transition-colors">
                      {doc.name}
                    </span>
                    <span className="ml-auto text-[11.5px] font-mono-petal text-[#716770] shrink-0">
                      {formatBytes(doc.sizeBytes)}
                    </span>
                  </button>

                  <div className="flex items-center gap-0.5 opacity-0 group-hover/doc:opacity-100 transition-opacity shrink-0">
                    <PetalTooltip label={t("mediaCard.openFile")}>
                      <button
                        type="button"
                        onClick={() => void openVaultFile(doc)}
                        className="w-6 h-6 rounded-full flex items-center justify-center text-[#716770] hover:bg-[#FEF1F5] hover:text-[#272127]"
                      >
                        <ExternalLink className="w-3 h-3" strokeWidth={1.6} />
                      </button>
                    </PetalTooltip>
                    {editMode && (
                      <PetalTooltip label={t("mediaCard.removeFile")}>
                        <button
                          type="button"
                          onClick={() => void removeItem(doc)}
                          className="w-6 h-6 rounded-full flex items-center justify-center text-[#716770] hover:bg-[#FFF0F3] hover:text-[#D1435B]"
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
              className="w-full h-36 rounded-[10px] border border-dashed border-[#DFC7CE] hover:border-[#C2436B] bg-white/55 hover:bg-white/85 flex flex-col items-center justify-center gap-1.5 text-center transition-colors px-4"
            >
              <Upload className="w-4 h-4 text-[#C2436B]" strokeWidth={1.6} />
              <span className="text-[12.5px] font-medium text-[#272127]">
                {t("mediaCard.dropZone")}
              </span>
              <span className="text-[11px] text-[#9A8A92]">
                {t("mediaCard.emptyVault")}
              </span>
            </button>
          ) : (
            <div className="w-full h-28 flex items-center justify-center text-[12px] text-[#9A8A92]">
              {t("mediaCard.emptyVault")}
            </div>
          ))}
      </div>

      {editMode && data.items.length > 0 && (
        <div className="pt-2 flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="h-6 px-2 rounded-[6px] text-[11.5px] font-medium text-[#716770] hover:text-[#272127] hover:bg-[#FEF1F5] inline-flex items-center gap-1 transition-colors"
          >
            <Plus className="w-3 h-3 text-[#C2436B]" strokeWidth={1.9} />
            <span>{t("mediaCard.browse")}</span>
          </button>
          <span className="text-[10.5px] text-[#9A8A92]">
            {t("mediaCard.dropZone")}
          </span>
        </div>
      )}
    </div>
  );
}

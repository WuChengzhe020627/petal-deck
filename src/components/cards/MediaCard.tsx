import { useEffect, useRef, useState } from "react";
import {
  Check,
  ClipboardPaste,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import { isTauriRuntime } from "@/lib/platform";
import { findInAsset, type AssetSnippet } from "@/lib/assetSearch";
import { useI18n } from "@/i18n";
import {
  acceptedFiles,
  openVaultFile,
  resolveMediaSrc,
} from "@/lib/storage";
import type { MediaCardData, MediaItem } from "@/types/workspace";
import { PetalTooltip } from "../ui/PetalTooltip";
import { EditTools } from "./EditTools";

interface MediaCardProps {
  findQuery: string;
  fileMatches?: Map<string, AssetSnippet>;
  upload?: "busy" | "failed";
  onUpload: (files: (File | string)[]) => void;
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
  findQuery,
  fileMatches,
  upload,
  onUpload,
  data,
  editMode,
  onChange,
  onOpenLightbox,
}: MediaCardProps) {
  const { t } = useI18n();
  const [dragActive, setDragActive] = useState(false);
  const [openError, setOpenError] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const [showPaste, setShowPaste] = useState(false);
  const [path, setPath] = useState("");
  const native = isTauriRuntime();
  const busy = upload === "busy";
  useEffect(() => {
    if (!editMode) { setShowPaste(false); setPath(""); }
  }, [editMode]);

  const submitPath = () => {
    if (!editMode || busy || !path.trim()) return;
    onUpload([path.trim()]);
    setPath("");
    setShowPaste(false);
  };

  const images = data.items.filter(isImageItem);
  const documents = data.items.filter((item) => !isImageItem(item));

  const openFile = (item: MediaItem) => {
    setOpenError(false);
    void openVaultFile(item).catch(() => setOpenError(true));
  };

  const browse = () => {
    if (editMode && !busy) picker.current?.click();
  };

  const removeItem = (item: MediaItem) => {
    if (busy) return;
    onChange({ items: data.items.filter((x) => x.id !== item.id) });
  };

  return (
    <div
      tabIndex={editMode ? 0 : -1}
      onPaste={(e) => {
        if (!editMode || busy || !e.clipboardData.files.length) return;
        e.preventDefault();
        setShowPaste(false);
        onUpload(Array.from(e.clipboardData.files));
      }}
      onDragOver={(e) => {
        e.preventDefault();
        if (!editMode || busy) return;
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={(e) => {
        e.preventDefault();
        if (!editMode || busy) return;
        setDragActive(false);
        setShowPaste(false);
        onUpload(Array.from(e.dataTransfer.files));
      }}
      className={`h-full flex flex-col focus:outline-none rounded-[10px] transition-colors ${
        editMode && dragActive
          ? "bg-(--accent-soft)/70 ring-1.5 ring-dashed ring-(--accent)"
          : ""
      }`}
    >
      <input
        type="file"
        multiple
        className="hidden"
        accept={acceptedFiles}
        ref={picker}
        disabled={!editMode || busy}
        aria-label={t("mediaCard.browse")}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          if (!editMode || busy || !files.length) return;
          setShowPaste(false);
          setOpenError(false);
          onUpload(files);
        }}
      />
      {(busy || upload === "failed" || openError) && (
        <div data-find-ignore role="status" className="shrink-0 pb-2 text-[11.5px] text-(--ink-secondary)">
          {busy ? t("storage.adding") : upload === "failed" ? t("storage.uploadFailed") :
            t("storage.openFailed")}
        </div>
      )}

      <EditTools open={native && editMode && showPaste}>
        <div data-find-ignore className="flex items-center gap-1 pb-2">
          <input
            autoFocus
            type="text"
            autoComplete="off"
            spellCheck={false}
            value={path}
            onChange={(event) => setPath(event.target.value)}
            placeholder={t("storage.filePath")}
            aria-label={t("storage.filePath")}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              if (event.key === "Enter") submitPath();
              if (event.key === "Escape") { event.preventDefault(); setShowPaste(false); }
            }}
            className="min-w-0 flex-1 bg-(--accent-soft)/70 rounded-[9px] h-7 px-2 text-[12px] outline-none"
          />
          <PetalTooltip label={t("storage.addFile")}>
            <button type="button" onClick={submitPath} disabled={!path.trim() || busy} aria-label={t("storage.addFile")} className="size-6 grid place-items-center rounded-full text-(--accent) hover:bg-(--accent-soft) disabled:opacity-40">
              <Check className="size-3.5" strokeWidth={1.5} />
            </button>
          </PetalTooltip>
        </div>
      </EditTools>
      <div className="flex-1 petal-scroll space-y-3 pr-0.5">
        {/* Clean Image Gallery Grid (Caption neatly below thumbnail, zero dark overlay bar) */}
        {images.length > 0 && (
          <div className="grid grid-cols-2 @max-[220px]/card:grid-cols-1 gap-3 pt-0.5">
            {images.map((img, idx) => {
              const src = resolveMediaSrc(img);
              return (
                <div key={img.id} data-media-id={img.id} className="group/img min-w-0">
                  <div className="relative aspect-[16/10] rounded-[10px] overflow-hidden border border-(--card-border) bg-[#FAF3F5]">
                    <button
                      type="button"
                      onClick={() => onOpenLightbox(images, idx)}
                      className="w-full h-full block rounded-[9px]"
                    >
                      {src ? (
                        <img
                          src={src}
                          alt={img.name}
                          className="w-full h-full object-cover transition-transform duration-200 group-hover/img:scale-[1.03]"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-(--ink-muted)">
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
                          className="petal-fixed-ink opacity-0 group-hover/img:opacity-100 focus-visible:opacity-100 absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-white/92 border border-(--card-border) text-(--ink-secondary) hover:text-(--danger) flex items-center justify-center shadow-sm transition-opacity"
                        >
                          <Trash2 className="w-3 h-3" strokeWidth={1.7} />
                        </button>
                      </PetalTooltip>
                    )}
                  </div>
                  <div className="mt-1.5 text-[11.5px] text-(--ink-secondary) truncate">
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
              const match = fileMatches?.get(doc.assetId ?? doc.id);
              const isSheet = /\.(xlsx|xls|csv|tsv)$/i.test(doc.name);
              const DocIcon = isSheet ? FileSpreadsheet : FileText;
              return (
                <div
                  key={doc.id}
                  data-media-id={doc.id}
                  className="group/doc flex flex-wrap items-center justify-between gap-x-2 py-2 first:pt-0.5 last:pb-0.5"
                >
                  <button
                    type="button"
                    onClick={() => openFile(doc)}
                    className="flex items-center gap-2 min-w-0 flex-1 text-left group-hover/doc:text-(--accent) transition-colors"
                  >
                    <DocIcon
                      className="w-4 h-4 text-(--ink-muted) group-hover/doc:text-(--accent) shrink-0 transition-colors"
                      strokeWidth={1.6}
                    />
                    <span data-find-text className="text-[12.5px] font-medium text-(--ink-primary) group-hover/doc:text-(--accent-hover) truncate transition-colors">
                      {doc.name}
                    </span>
                    <span className="ml-auto @max-[280px]/card:hidden text-[11.5px] font-mono-petal text-(--ink-secondary) shrink-0">
                      {formatBytes(doc.sizeBytes)}
                    </span>
                  </button>

                  <div className={`flex items-center gap-0.5 opacity-0 group-hover/doc:opacity-100 focus-within:opacity-100 transition-[width,opacity] duration-150 ease-out shrink-0 ${editMode ? "w-[50px]" : "w-6"}`}>
                    <PetalTooltip label={t("mediaCard.openFile")}>
                      <button
                        type="button"
                        onClick={() => openFile(doc)}
                        className="w-6 h-6 rounded-full flex items-center justify-center text-(--ink-secondary) hover:bg-(--accent-soft) hover:text-(--ink-primary)"
                      >
                        <ExternalLink className="w-3 h-3" strokeWidth={1.6} />
                      </button>
                    </PetalTooltip>
                    {editMode && (
                      <PetalTooltip label={t("mediaCard.removeFile")}>
                        <button
                          type="button"
                          onClick={() => void removeItem(doc)}
                          className="w-6 h-6 rounded-full flex items-center justify-center text-(--ink-secondary) hover:bg-[#FFF0F3] hover:text-(--danger)"
                        >
                          <Trash2 className="w-3 h-3" strokeWidth={1.6} />
                        </button>
                      </PetalTooltip>
                    )}
                  </div>
                  {findQuery && match && <FileExcerpt key={findQuery} first={match} item={doc} query={findQuery} />}
                </div>
              );
            })}
          </div>
        )}

        {/* Minimal Empty State */}
        {data.items.length === 0 && (
          <div className={`relative transition-[height] duration-200 ease-out ${editMode ? "h-36" : "h-28"}`}>
            <button
              type="button"
              inert={!editMode}
              disabled={!editMode || busy}
              onClick={browse}
              className={`petal-fixed-ink absolute inset-0 w-full h-full rounded-[10px] border border-dashed border-[#DFC7CE] hover:border-(--accent) bg-white/55 hover:bg-white/85 flex flex-col items-center justify-center gap-1.5 text-center transition-[opacity,border-color,background-color] px-4 ${editMode ? "" : "opacity-0"}`}
            >
              <Upload className="w-4 h-4 text-(--accent)" strokeWidth={1.6} />
              <span className="text-[12.5px] font-medium text-(--ink-primary)">
                {t("mediaCard.dropZone")}
              </span>
              <span className="text-[11px] text-(--ink-muted)">
                {t("mediaCard.browse")}
              </span>
            </button>
            <div
              data-find-ignore
              inert={editMode}
              className={`h-full flex items-center justify-center text-[12px] text-(--ink-muted) transition-opacity ${editMode ? "opacity-0" : ""}`}
            >
              {t("mediaCard.emptyVault")}
            </div>
          </div>
        )}
      </div>

      <EditTools open={editMode && (native || data.items.length > 0)}>
        <div data-find-ignore className="pt-2 flex items-center justify-between">
          {data.items.length > 0 && <button
            type="button"
            onClick={browse}
            disabled={busy}
            className="h-6 px-2 rounded-[9px] text-[11.5px] font-medium text-(--ink-secondary) hover:text-(--ink-primary) hover:bg-(--accent-soft) inline-flex items-center gap-1 transition-colors"
          >
            <Plus className="w-3 h-3 text-(--accent)" strokeWidth={1.9} />
            <span>{t("mediaCard.browse")}</span>
          </button>}
          {data.items.length > 0 && <span className="@max-[300px]/card:hidden text-[10.5px] text-(--ink-muted)">
            {t("mediaCard.dropZone")}
          </span>}
          {native && (
            <PetalTooltip label={t("storage.filePath")}>
              <button
                type="button"
                disabled={busy}
                aria-label={t("storage.filePath")}
                aria-expanded={showPaste}
                onClick={() => setShowPaste(!showPaste)}
                className="ml-auto size-6 rounded-[9px] grid place-items-center hover:bg-(--accent-soft) text-(--ink-secondary) hover:text-(--accent)"
              >
                <ClipboardPaste className="size-3.5" strokeWidth={1.5} />
              </button>
            </PetalTooltip>
          )}
        </div>
      </EditTools>
    </div>
  );
}

// The worker keeps full text and match positions. Only mount a small window.
function FileExcerpt({ item, query, first }: { item: MediaItem; query: string; first: AssetSnippet }) {
  const [active, setActive] = useState(0);
  const [snippet, setSnippet] = useState(first);
  useEffect(() => {
    if (!active) {
      setSnippet(first);
      return;
    }
    let cancelled = false;
    void findInAsset(item, query, active).then((result) => {
      if (!cancelled && result) setSnippet(result);
    });
    return () => { cancelled = true; };
  }, [active, first, item, query]);
  const { text, marks, selected, leading, trailing } = snippet;
  const parts = [];
  let cursor = 0;
  for (const pos of marks) {
    parts.push(text.slice(cursor, pos));
    cursor = pos + query.length;
    parts.push(<mark key={pos} className="petal-file-hit" data-selected={pos === selected}>{text.slice(pos, cursor)}</mark>);
  }
  return (
    <div
      data-file-matches={first.count}
      ref={(element) => {
        if (!element) return;
        const select = (event: Event) => setActive((event as CustomEvent<number>).detail);
        element.addEventListener("petal:excerpt", select);
        return () => element.removeEventListener("petal:excerpt", select);
      }}
      className="w-full mt-1.5 pl-6 text-[11.5px] text-(--ink-secondary) [overflow-wrap:anywhere] select-text"
    >
      {leading && "…"}{parts}{text.slice(cursor)}{trailing && "…"}
    </div>
  );
}

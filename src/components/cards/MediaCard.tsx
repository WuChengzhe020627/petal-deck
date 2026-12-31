import { useEffect, useRef, useState } from "react";
import { AnimatePresence } from "framer-motion";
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
  X,
} from "lucide-react";
import { isTauriRuntime } from "@/lib/platform";
import { restoreFocus } from "@/lib/restoreFocus";
import { findInAsset, type AssetSnippet } from "@/lib/assetSearch";
import { useI18n } from "@/i18n";
import type { OpenDocuments } from "@/hooks/useOpenDocuments";
import {
  acceptedFiles,
  resolveMediaSrc,
  type MediaUpload,
} from "@/lib/storage";
import type { MediaCardData, MediaItem } from "@/types/workspace";
import { PetalTooltip } from "../ui/PetalTooltip";
import { ContentHeight } from "../ui/ContentHeight";
import { SettingsDrawer } from "../ui/SettingsDrawer";
import { EditTools } from "./EditTools";
import { AnimatedEntry } from "./EntryList";
import { useRemoval } from "./useRemoval";

interface MediaCardProps {
  fileActions: OpenDocuments;
  findQuery: string;
  fileMatches?: Map<string, AssetSnippet>;
  upload?: MediaUpload;
  onUpload: (files: (File | string)[], beforeItemId?: string) => void;
  onDismissUpload: () => void;
  data: MediaCardData;
  editMode: boolean;
  onChange: (next: MediaCardData) => void;
  onOpenLightbox: (images: MediaItem[], index: number) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

function isImageItem(item: MediaItem): boolean {
  return item.mimeType.startsWith("image/");
}

export function MediaCard({
  fileActions,
  findQuery,
  fileMatches,
  upload,
  onUpload: addFiles,
  onDismissUpload,
  data,
  editMode,
  onChange,
  onOpenLightbox,
}: MediaCardProps) {
  const { t } = useI18n();
  const [dragActive, setDragActive] = useState(false);
  const [dragBefore, setDragBefore] = useState<string>();
  const [openError, setOpenError] = useState(false);
  const opening = useRef(0);
  const root = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const before = useRef<string>(undefined);
  const [showPaste, setShowPaste] = useState(false);
  const [path, setPath] = useState("");
  const native = isTauriRuntime();
  const busy = upload === "busy";
  const failure = busy ? undefined : upload;
  let message = "";
  if (busy) message = t("storage.adding");
  else if (failure) {
    const { reason, extension, skipped, total } = failure;
    message = t(`storage.${reason}`, { extension: extension ?? "" });
    if (total > 1) message = t(skipped > 1 ? "storage.skippedMany" : "storage.skipped", { skipped, total, reason: message });
  } else if (openError) message = t("storage.openFailed");
  const removal = useRemoval<MediaItem>(editMode && !busy, data.items);
  const gallery = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!editMode) { setShowPaste(false); setPath(""); }
  }, [editMode]);

  const clearMessage = () => {
    opening.current++;
    setOpenError(false);
    if (failure) onDismissUpload();
  };

  const onUpload = (files: (File | string)[], anchor?: string) => {
    if (!files.length) return;
    opening.current++;
    setOpenError(false);
    addFiles(files, anchor);
  };

  const submitPath = () => {
    if (!editMode || busy || !path.trim()) return;
    onUpload([path.trim()]);
    setPath("");
    setShowPaste(false);
  };

  const images = data.items.filter(isImageItem);
  const documents = data.items.filter((item) => !isImageItem(item));

  const openFile = (item: MediaItem) => {
    clearMessage();
    const request = opening.current;
    void fileActions.open(item).catch(() => {
      if (request === opening.current) setOpenError(true);
    });
  };

  const browse = (itemId?: string) => {
    if (!editMode || busy) return;
    before.current = itemId;
    picker.current?.click();
  };

  const target = (node: EventTarget) => node instanceof Element
    ? node.closest<HTMLElement>("[data-media-id]")?.dataset.mediaId : undefined;

  const removeItem = (item: MediaItem) => {
    const ordered = [...images, ...documents];
    const index = ordered.indexOf(item);
    const next = ordered[index + 1] ?? ordered[index - 1];
    onChange({ ...data, items: data.items.filter(x => x !== item) });
    restoreFocus(() => gallery.current?.querySelector<HTMLButtonElement>(
      next ? `[data-media-id="${CSS.escape(next.id)}"] button` : "button:enabled:not([inert] *)",
    ));
  };

  return (
    <div
      ref={root}
      tabIndex={editMode ? 0 : -1}
      onPaste={(e) => {
        if (!editMode || busy || !e.clipboardData.files.length) return;
        e.preventDefault();
        setShowPaste(false);
        onUpload(Array.from(e.clipboardData.files), target(e.target));
      }}
      onDragOver={(e) => {
        e.preventDefault();
        if (!editMode || busy) return;
        setDragActive(true);
        setDragBefore(target(e.target));
      }}
      onDragLeave={event => {
        if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
        setDragActive(false);
        setDragBefore(undefined);
      }}
      onDrop={(e) => {
        e.preventDefault();
        if (!editMode || busy) return;
        setDragActive(false);
        setDragBefore(undefined);
        setShowPaste(false);
        onUpload(Array.from(e.dataTransfer.files), target(e.target));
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
          const anchor = before.current;
          before.current = undefined;
          event.currentTarget.value = "";
          if (!editMode || busy || !files.length) return;
          setShowPaste(false);
          onUpload(files, anchor);
        }}
      />
      <AnimatePresence initial={false}>
        {message && (
          <SettingsDrawer className="shrink-0">
            <ContentHeight>
              <div data-find-ignore className="flex items-center gap-1 pb-1 text-[11.5px] text-(--ink-secondary)">
                <span role="status" className="flex-1 min-w-0 [overflow-wrap:anywhere]">{message}</span>
                {!busy && (
                  <PetalTooltip label={t("mediaCard.dismiss")}>
                    <button
                      type="button"
                      aria-label={t("mediaCard.dismiss")}
                      className="size-6 grid place-items-center rounded-[8px] hover:bg-(--accent-soft) hover:text-(--accent)"
                      onClick={() => {
                        clearMessage();
                        restoreFocus(() => root.current);
                      }}
                    >
                      <X className="size-3.5" strokeWidth={1.5} />
                    </button>
                  </PetalTooltip>
                )}
              </div>
            </ContentHeight>
          </SettingsDrawer>
        )}
      </AnimatePresence>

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
      <div ref={gallery} className="flex-1 petal-scroll pr-0.5">
        {/* Keep both lists on one measured surface through their last exit. */}
        <div>
          <ul aria-label={t("mediaCard.images")} className="petal-sort-list empty:hidden grid grid-cols-2 @max-[220px]/card:grid-cols-1 gap-x-3 gap-y-2.5">
            <AnimatePresence initial={false}>
              {images.map((img, idx) => {
                const src = resolveMediaSrc(img);
                return (
                  <AnimatedEntry key={img.id} count={data.items.length} mediaId={img.id}
                    className={`group/img relative min-w-0 pt-0.5 ${dragBefore === img.id ? "petal-drop-before" : ""}`}>
                    <button
                      type="button"
                      onClick={() => onOpenLightbox(images, idx)}
                      aria-label={img.name}
                      className="block w-full rounded-[10px] text-left"
                    >
                      <span className="block aspect-[16/10] rounded-[10px] overflow-hidden border border-(--card-border) bg-[#FAF3F5]">
                        {src ? (
                          <img
                            src={src}
                            alt={img.name}
                            className="w-full h-full object-cover transition-transform duration-200 group-hover/img:scale-[1.03]"
                          />
                        ) : (
                          <span className="w-full h-full flex items-center justify-center text-(--ink-muted)">
                            <ImageIcon className="w-5 h-5" strokeWidth={1.5} />
                          </span>
                        )}
                      </span>
                      <span data-find-text className="block mt-1.5 text-[11.5px] text-(--ink-secondary) truncate transition-colors group-hover/img:text-(--accent-hover)">
                        {img.name}
                      </span>
                    </button>
                    {editMode && (
                      <div className="absolute inset-x-px top-[3px] h-0">
                        <PetalTooltip label={t("mediaCard.insert")}>
                          <button
                            type="button"
                            disabled={busy}
                            aria-label={t("mediaCard.insert")}
                            onClick={() => browse(img.id)}
                            className="petal-fixed-ink opacity-0 group-hover/img:opacity-100 focus-visible:opacity-100 absolute top-1.5 left-1.5 size-6 rounded-full bg-white/92 border border-(--card-border) text-(--ink-secondary) hover:text-(--accent) grid place-items-center shadow-sm transition-opacity"
                          >
                            <Plus className="size-3.5" strokeWidth={1.7} />
                          </button>
                        </PetalTooltip>
                        <PetalTooltip label={t("mediaCard.removeFile")}>
                          <button
                            type="button"
                            aria-label={t("mediaCard.removeFile")}
                            disabled={busy}
                            {...removal.trigger(img)}
                            className="petal-fixed-ink opacity-0 group-hover/img:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100 absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-white/92 border border-(--card-border) text-(--ink-secondary) hover:text-(--danger) flex items-center justify-center shadow-sm transition-opacity"
                          >
                            <Trash2 className="w-3 h-3" strokeWidth={1.7} />
                          </button>
                        </PetalTooltip>
                      </div>
                    )}
                  </AnimatedEntry>
                );
              })}
            </AnimatePresence>
          </ul>

          <EditTools open={images.length > 0 && documents.length > 0}>
            <div className="py-3"><div className="petal-divider" /></div>
          </EditTools>

          <ul aria-label={t("mediaCard.documents")} className="petal-sort-list empty:hidden divide-y divide-(--card-border)">
            <AnimatePresence initial={false}>
              {documents.map((doc) => {
                const assetId = doc.assetId ?? doc.id;
                const change = fileActions.changes.get(assetId);
                const file = fileMatches?.get(assetId);
                const match = file?.count ? file : file?.words?.get(findQuery.toLowerCase());
                const isSheet = /\.(xlsx|xls|csv|tsv)$/i.test(doc.name);
                const DocIcon = isSheet ? FileSpreadsheet : FileText;
                // Match the native opener even when a restored display name differs.
                const textEditor = doc.mimeType === "text/plain" && !/\.txt$/i.test(doc.relPath ?? doc.name);
                const openLabel = t(!native ? "mediaCard.download" : textEditor ? "mediaCard.openText" : "mediaCard.openFile");
                const action = editMode ? t("mediaCard.insert") : openLabel;
                return (
                  <AnimatedEntry
                    key={doc.id}
                    count={data.items.length}
                    mediaId={doc.id}
                    className={`group/doc relative flex flex-wrap items-center justify-between gap-x-2 py-2 first:pt-0.5 last:pb-0.5 ${dragBefore === doc.id ? "petal-drop-before" : ""}`}
                  >
                    <button
                      type="button"
                      aria-description={openLabel}
                      onClick={() => openFile(doc)}
                      className="flex items-center gap-2 min-w-0 flex-1 text-left group-hover/doc:text-(--accent) transition-colors"
                    >
                      <DocIcon
                        className="w-4 h-4 text-(--ink-muted) group-hover/doc:text-(--accent) shrink-0 transition-colors"
                        strokeWidth={1.6}
                      />
                      <PetalTooltip label={openLabel}>
                        <span data-find-text className="text-[12.5px] font-medium text-(--ink-primary) group-hover/doc:text-(--accent-hover) truncate transition-colors">
                          {doc.name}
                        </span>
                      </PetalTooltip>
                      <span className="ml-auto @max-[280px]/card:hidden text-[11.5px] font-mono-petal text-(--ink-secondary) shrink-0">
                        {formatBytes(doc.sizeBytes)}
                      </span>
                    </button>

                    <div className="flex items-center gap-0.5 w-[50px] opacity-0 group-hover/doc:opacity-100 focus-within:opacity-100 has-aria-expanded:opacity-100 transition-opacity duration-150 ease-out shrink-0">
                      <PetalTooltip label={action}>
                        <button
                          type="button"
                          aria-label={action}
                          disabled={editMode && busy}
                          onClick={() => editMode ? browse(doc.id) : openFile(doc)}
                          className="w-6 h-6 rounded-full flex items-center justify-center text-(--ink-secondary) hover:bg-(--accent-soft) hover:text-(--ink-primary)"
                        >
                          {editMode ? <Plus className="petal-fade-in size-3.5" strokeWidth={1.6} /> :
                            <ExternalLink className="petal-fade-in size-3" strokeWidth={1.6} />}
                        </button>
                      </PetalTooltip>
                      {editMode && (
                        <PetalTooltip label={t("mediaCard.removeFile")}>
                          <button
                            type="button"
                            aria-label={t("mediaCard.removeFile")}
                            disabled={busy}
                            {...removal.trigger(doc)}
                            className="w-6 h-6 rounded-full flex items-center justify-center text-(--ink-secondary) hover:bg-[#FFF0F3] hover:text-(--danger)"
                          >
                            <Trash2 className="w-3 h-3" strokeWidth={1.6} />
                          </button>
                        </PetalTooltip>
                      )}
                    </div>
                    <div className="basis-full min-w-0 empty:hidden" data-find-ignore>
                      <EditTools open={!!change}>
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 text-[11.5px] text-(--ink-secondary)">
                          <span role="status">{t(change?.state === "failed" ? "mediaCard.refreshFailed" : "mediaCard.changed")}</span>
                          <button
                            type="button"
                            className="shrink-0 px-2 py-1 rounded-[8px] bg-(--accent-soft) text-(--accent-hover) hover:bg-(--card-tint-rose) transition-colors disabled:opacity-50"
                            disabled={busy || change?.state === "updating"}
                            onClick={event => {
                              const trigger = event.currentTarget;
                              const opener = trigger.closest("[data-media-id]")?.querySelector("button");
                              void fileActions.refresh(assetId).then(() => {
                                if (document.activeElement === trigger || document.activeElement === document.body)
                                  restoreFocus(() => opener);
                              });
                            }}
                          >
                            {t(change?.state === "updating" ? "mediaCard.refreshing" : "mediaCard.refresh")}
                          </button>
                        </div>
                      </EditTools>
                    </div>
                    {findQuery && match && (
                      <FileExcerpt key={findQuery} first={match} item={doc} query={match.term ?? findQuery} />
                    )}
                  </AnimatedEntry>
                );
              })}
            </AnimatePresence>
          </ul>
        </div>

        {/* Minimal Empty State */}
        <EditTools open={data.items.length === 0}>
          <div className={`relative transition-[height] duration-200 ease-out ${editMode ? "h-36" : "h-28"}`}>
            <button
              type="button"
              inert={!editMode}
              disabled={!editMode || busy}
              onClick={() => browse()}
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
        </EditTools>
      </div>

      <EditTools open={editMode && (native || data.items.length > 0)}>
        <div data-find-ignore className="pt-2 flex items-center justify-between">
          {data.items.length > 0 && <button
            type="button"
            onClick={() => browse()}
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
                onClick={() => {
                  if (!showPaste) clearMessage();
                  setShowPaste(!showPaste);
                }}
                className="ml-auto size-6 rounded-[9px] grid place-items-center hover:bg-(--accent-soft) text-(--ink-secondary) hover:text-(--accent)"
              >
                <ClipboardPaste className="size-3.5" strokeWidth={1.5} />
              </button>
            </PetalTooltip>
          )}
        </div>
      </EditTools>
      {removal.prompt(item => t("mediaCard.confirmRemove", { name: item.name }), removeItem, {
        detail: t("mediaCard.removeDetail"), confirmLabel: t("mediaCard.removeFile"),
      })}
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

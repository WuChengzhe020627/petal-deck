import { useRef, useState } from "react";
import { ArchiveRestore, Check, FileArchive, FolderOpen, RefreshCw, Upload } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { useI18n, type TranslationKey } from "@/i18n";
import { loadWorkspace, openDataFolder } from "@/lib/storage";
import { detectHostPlatform, isTauriRuntime } from "@/lib/platform";
import type { WorkspaceSnapshot } from "@/types/workspace";
import { EditTools } from "./cards/EditTools";
import { restoreFocus } from "@/lib/restoreFocus";
import { ContentHeight } from "./ui/ContentHeight";
import { PetalTooltip } from "./ui/PetalTooltip";

export type VaultAction = "export" | "import" | "reindex" | "open" | "list" | "reveal" | "pick";

function missingFile(reason: unknown) {
  if (typeof reason !== "string" || !reason.startsWith("missing-asset:")) return;
  try {
    const { name, page, card } = JSON.parse(reason.slice("missing-asset:".length));
    if ([name, page, card].every(value => typeof value === "string")) {
      return [page, card, name].filter(Boolean).join(" › ");
    }
  } catch { /* Only display a recognized, structured error. */ }
}

export interface VaultProps {
  dataDir: string;
  busy: boolean;
  unfinished: boolean;
  onBusy: (action?: VaultAction) => void;
  flush: () => Promise<void>;
  onRefresh: (snapshot: WorkspaceSnapshot, restore: boolean) => void;
}

const action =
  "h-7 px-2 rounded-[9px] border border-(--card-border) hover:bg-(--accent-soft) text-[11.5px] font-medium text-(--ink-primary) inline-flex items-center gap-1.5 shrink-0 transition-colors disabled:opacity-50";
const icon = "size-3.5 text-(--accent)";

// A blurred path input shows its beginning. Start the confirmation at the
// filename and leave the full path available for comparison and copying.
function revealFilename(element: HTMLElement | null) {
  if (!element) return;
  element.scrollTop = element.scrollHeight;
  if (element.scrollTop > 0) element.tabIndex = 0;
}

export function VaultSettings({ dataDir, busy, unfinished, onBusy, flush, onRefresh }: VaultProps) {
  const { t } = useI18n();
  const [includeKey, setIncludeKey] = useState(false);
  const [importing, setImporting] = useState(false);
  const [backups, setBackups] = useState<string[]>([]);
  const [path, setPath] = useState("");
  const [file, setFile] = useState<File>();
  const picker = useRef<HTMLInputElement>(null);
  const pickButton = useRef<HTMLButtonElement>(null);
  const restoreButton = useRef<HTMLButtonElement>(null);
  const [confirm, setConfirm] = useState(false);
  const [status, setStatus] = useState<{ key: TranslationKey; name?: string; error?: boolean }>();
  const native = isTauriRuntime();
  const byPath = native && detectHostPlatform() !== "linux";

  function pick(source: string | File) {
    setFile(typeof source === "string" ? undefined : source);
    setPath(typeof source === "string" ? source : source.name);
    setConfirm(false);
    setStatus(undefined);
  }

  function chooseZip(zip: File) {
    if (busy || !importing) return;
    if (!/\.zip$/i.test(zip.name)) {
      pick("");
      setStatus({ key: "storage.invalid", error: true });
    } else if (zip.size > 256 * 1024 * 1024) {
      pick("");
      setStatus({ key: byPath ? "storage.large" : "storage.largePath", error: true });
    } else pick(zip);
  }

  function cancelRestore() {
    setConfirm(false);
    restoreFocus(() => restoreButton.current);
  }

  async function run(action: VaultAction) {
    if (busy) return;
    onBusy(action);
    if (action !== "reveal") setStatus(undefined);
    let replaced = false;
    try {
      if (action === "import" || action === "export" || action === "reindex") await flush();
      if (action === "pick") {
        const selected = await invoke<string | null>("pick_vault");
        if (selected) pick(selected);
      } else if (action === "reveal") {
        await invoke("reveal_backup", { name: status?.name });
      } else if (action === "open") {
        await openDataFolder(dataDir);
      } else if (action === "list") {
        setBackups(await invoke<string[]>("list_backups"));
      } else if (action === "export") {
        const name = await invoke<string>("export_vault", { includeKey });
        setIncludeKey(false);
        setImporting(false);
        setStatus({ key: "storage.exported", name });
      } else {
        const restore = action === "import";
        if (!restore) await invoke("reindex");
        else if (file) await invoke("import_vault_bytes", await file.arrayBuffer());
        else await invoke("import_vault", { path: path.trim() });
        replaced = restore;
        const snapshot = await loadWorkspace();
        onRefresh(snapshot, restore);
        setImporting(false);
        pick("");
        setIncludeKey(false);
        setStatus({ key: restore ? "storage.saved" : "storage.indexed" });
      }
    } catch (reason) {
      // Never let a stale editor write into a successfully replaced database.
      if (replaced) {
        window.location.reload();
        return;
      }
      const name = action === "export" ? missingFile(reason) : undefined;
      setStatus({
        key: name ? "storage.missingFile" : action === "import" ? "storage.invalid" : "storage.failed",
        error: true, name,
      });
    } finally {
      setConfirm(false);
      onBusy();
      if (action === "pick") restoreFocus(() => pickButton.current);
    }
  }

  return (
    <div className="pt-1 pb-3.5 space-y-2">
      <div className="flex items-center gap-2">
        <div className="flex-1 min-w-0 px-2.5 py-1.5 rounded-[9px] bg-[#FAF3F5] border border-(--card-border) font-mono-petal text-[11px] text-(--ink-secondary) truncate select-text">
          {native ? dataDir : t("storage.browser")}
        </div>
        {native && (
          <button type="button" className={action} onClick={() => void run("open")}>
            <FolderOpen className={icon} strokeWidth={1.5} />
            {t("settings.openDataFolder")}
          </button>
        )}
      </div>
      {!native && <div className="text-[11.5px] text-(--ink-muted)">{t("storage.desktop")}</div>}
      {native && (
        <>
          <div className="flex gap-1.5 flex-wrap">
            <button type="button" className={action} onClick={() => void run("export")}>
              <FileArchive className={icon} strokeWidth={1.5} />
              {t("storage.export")}
            </button>
            <button
              type="button"
              aria-expanded={importing}
              className={action}
              onClick={() => {
                pick("");
                setImporting(!importing);
                if (!importing) void run("list");
              }}
            >
              <Upload className={icon} strokeWidth={1.5} />
              {t("storage.import")}
            </button>
            <PetalTooltip label={t("settings.embeddingWarnDesc")} side="top">
              <button type="button" className={action} onClick={() => void run("reindex")}
                aria-description={t("settings.embeddingWarnDesc")}>
                <RefreshCw className={icon} strokeWidth={1.5} />
                {t("storage.reindex")}
              </button>
            </PetalTooltip>
          </div>
          <button
            type="button"
            role="checkbox"
            aria-checked={includeKey}
            className="flex items-center gap-1.5 text-[11.5px] text-(--ink-secondary)"
            onClick={() => setIncludeKey(!includeKey)}
          >
            <span
              className="grid place-items-center size-3.5 rounded-[5px] border border-(--card-border) transition-colors data-[checked=true]:bg-(--accent) data-[checked=true]:border-(--accent)"
              data-checked={includeKey}
            >
              <Check className={`size-3 text-white transition-opacity duration-150 ${includeKey ? "opacity-100" : "opacity-0"}`} strokeWidth={1.5} />
            </span>
            {t("storage.includeKey")}
          </button>
          <EditTools open={includeKey}>
            <div className="text-[11.5px] text-(--danger)">{t("storage.keyWarning")}</div>
          </EditTools>
          <EditTools open={importing}>
            <div
              className="pt-1.5 space-y-2"
              onKeyDown={event => {
                if (!confirm || event.key !== "Escape" || event.nativeEvent.isComposing || event.keyCode === 229) return;
                event.preventDefault();
                cancelRestore();
              }}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                const zip = event.dataTransfer.files[0];
                if (zip) chooseZip(zip);
              }}
            >
              <div className="petal-divider mb-3" />
              <div className="flex gap-2 items-center">
                <input
                  ref={picker}
                  type="file"
                  accept=".zip"
                  className="hidden"
                  aria-label={t("storage.chooseZip")}
                  onChange={(event) => {
                    const zip = event.currentTarget.files?.[0];
                    event.currentTarget.value = "";
                    if (zip) chooseZip(zip);
                  }}
                />
                <button
                  ref={pickButton}
                  type="button"
                  className={action}
                  onClick={() => byPath ? void run("pick") : picker.current?.click()}
                >
                  <FolderOpen className={icon} strokeWidth={1.5} />
                  {t("storage.chooseZip")}
                </button>
                <input
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label={t("storage.path")}
                  placeholder={t("storage.path")}
                  className="petal-field rounded-[10px] text-[12px] px-2.5 h-8 min-w-0 flex-1 outline-none"
                  value={path}
                  onChange={(event) => pick(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229 || !path.trim()) return;
                    // Do not let the same Enter activate the newly focused Cancel.
                    event.preventDefault();
                    setConfirm(true);
                  }}
                />
                <button
                  ref={restoreButton}
                  disabled={!path.trim()}
                  type="button"
                  className={action}
                  onClick={() => setConfirm(true)}
                >
                  <ArchiveRestore className={icon} strokeWidth={1.5} />
                  {t("storage.restore")}
                </button>
              </div>
              <ContentHeight>
                {!confirm && backups.length > 0 && (
                  <div className="petal-scroll max-h-20" aria-label={t("storage.backups")}>
                    {backups.map((name) => (
                      <button
                        key={name}
                        type="button"
                        className="block w-full text-left truncate px-2 py-1 rounded-[8px] text-[11.5px] text-(--ink-secondary) hover:bg-(--accent-soft) aria-pressed:text-(--accent)"
                        aria-pressed={!file && path === name}
                        onClick={() => pick(name)}
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                )}
                {confirm && (
                  <div
                    role="alert"
                    className="petal-reveal flex items-center gap-2 bg-(--accent-soft) px-3 py-2 rounded-[12px] text-[12px]"
                  >
                    <span className="flex-1 min-w-0">
                      {t(unfinished ? "storage.confirmDrafts" : "storage.confirm")}
                      <span className="block">{t("settings.embeddingWarnDesc")}</span>
                      <bdi
                        ref={revealFilename}
                        className="block mt-1 max-h-14 petal-scroll overflow-x-hidden! overflow-y-scroll! select-text font-mono-petal text-[11px] [overflow-wrap:anywhere]"
                      >
                        {file?.name ?? path.trim()}
                      </bdi>
                    </span>
                    <button
                      type="button"
                      autoFocus
                      className="text-(--ink-secondary)"
                      onClick={cancelRestore}
                    >
                      {t("settings.cancel")}
                    </button>
                    <button
                      type="button"
                      className="px-2 py-1.5 rounded-[8px] bg-(--danger) text-white"
                      onClick={() => void run("import")}
                    >
                      {t("storage.restore")}
                    </button>
                  </div>
                )}
              </ContentHeight>
            </div>
          </EditTools>
          <ContentHeight>
            {(busy || status) && (
              <div className="text-[11.5px] select-text [overflow-wrap:anywhere]">
                <div role="status" className={status?.error ? "text-(--danger)" : "text-(--accent-hover)"}>
                  {busy ? t("storage.running") : status && t(status.key, { name: status.name ?? "" })}
                </div>
                {status?.key === "storage.exported" && (
                  <div className="flex items-center justify-between gap-2 pt-1.5 text-(--ink-secondary)">
                    {t("storage.keepCopy")}
                    <button type="button" className={action} onClick={() => void run("reveal")}>
                      <FolderOpen className={icon} strokeWidth={1.5} />
                      {t("storage.reveal")}
                    </button>
                  </div>
                )}
              </div>
            )}
          </ContentHeight>
        </>
      )}
    </div>
  );
}

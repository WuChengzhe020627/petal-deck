import { Channel, invoke } from "@tauri-apps/api/core";
import { AnimatePresence, motion } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { Download, RotateCw, ShieldCheck, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useI18n } from "@/i18n";
import { popoverMotion } from "@/lib/motion";
import { isTauriRuntime } from "@/lib/platform";
import { PetalTooltip } from "./ui/PetalTooltip";

export interface UpdatePillProps {
  ready: boolean;
  blocked: boolean;
  unfinished: boolean;
  flush: () => Promise<void>;
  setLocked: (locked: boolean) => void;
}

type Progress =
  | { phase: "downloading"; downloaded: number; total: number | null }
  | { phase: "verifying" };

type Status =
  | Progress
  | { phase: "update" | "retryDownload" | "canceling" }
  | { phase: "restart" | "updateFailed" | "saving" | "installing"; request: string };

function size(bytes: number) {
  return bytes < 1e6 ? Math.floor(bytes / 1e3) + " KB" : (bytes / 1e6).toFixed(1) + " MB";
}

// Keep the webview responsive. Only this pill re-renders as progress arrives.
export function UpdatePill({ ready, blocked, unfinished, flush, setLocked }: UpdatePillProps) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const [status, setStatus] = useState<Status>();
  const [warn, setWarn] = useState(false);
  const active = useRef<string | null>(null);
  const canceling = useRef(false);
  const installing = useRef(false);
  const hasWork = useRef(unfinished);
  useLayoutEffect(() => { hasWork.current = unfinished; }, [unfinished]);

  useEffect(() => {
    if (!ready || !isTauriRuntime()) return;
    let disposed = false;
    void invoke<boolean>("check_update").then((available) => {
      if (available && !disposed) setStatus({ phase: "update" });
    }).catch(() => {});
    return () => { disposed = true; };
  }, [ready]);

  useEffect(() => {
    if (!warn) return;
    const timer = window.setTimeout(() => setWarn(false), 5500);
    return () => window.clearTimeout(timer);
  }, [warn]);

  async function download() {
    if (blocked || active.current || installing.current) return;
    const request = crypto.randomUUID();
    active.current = request;
    canceling.current = false;
    try {
      const progress = new Channel<Progress>((event) => {
        if (active.current === request && !canceling.current) setStatus(event);
      });
      const verified = await invoke<boolean>("download_update", { request, progress });
      // A canceled request resolves false. Verification failure rejects.
      setStatus(verified ? { phase: "restart", request } : { phase: "update" });
    } catch {
      setStatus({ phase: "retryDownload" });
    } finally {
      active.current = null;
    }
  }

  async function cancel() {
    const request = active.current;
    if (!request || canceling.current || status?.phase !== "downloading") return;
    canceling.current = true;
    setStatus({ phase: "canceling" });
    try {
      await invoke("cancel_update", { request });
    } catch {
      if (active.current === request) {
        canceling.current = false;
        setStatus(status);
      }
    }
  }

  async function restart() {
    if (blocked || active.current || installing.current || !status || !("request" in status)) return;
    if (hasWork.current) {
      setWarn(true);
      return;
    }
    const { request } = status;
    installing.current = true;
    // Only the explicit restart click can take the writer lock. Stop accepting
    // changes before flushing pending debounces, including the focused editor.
    flushSync(() => {
      setLocked(true);
      setStatus({ phase: "saving", request });
    });
    let saved = false;
    try {
      await flush();
      if (hasWork.current) {
        setStatus({ phase: "restart", request });
        setWarn(true);
        return;
      }
      saved = true;
      setStatus({ phase: "installing", request });
      await invoke("install_update", { request });
      setStatus(undefined);
    } catch {
      // A failed save leaves both the global Retry banner and the verified
      // package intact. Never resume installation from a workspace retry.
      setStatus({ phase: saved ? "updateFailed" : "restart", request });
    } finally {
      setLocked(false);
      installing.current = false;
    }
  }

  if (!status) return null;
  const phase = status.phase;
  const running = status.phase === "downloading";
  const restartable = phase === "restart" || phase === "updateFailed";
  const actionable = restartable || phase === "update" || phase === "retryDownload";
  const percent = running && status.total
    ? Math.min(100, Math.floor(status.downloaded * 100 / status.total))
    : undefined;
  const label = running
    ? t("topbar.downloading", { progress: percent == null ? size(status.downloaded) : percent + "%" })
    : t(`topbar.${status.phase}`);
  const Icon = phase === "verifying" ? ShieldCheck : "request" in status ? RotateCw : Download;

  return (
    <div className="relative shrink-0">
      <div className={`relative isolate flex items-center justify-center h-[30px] w-[176px] rounded-full border border-[rgba(149,80,103,0.12)] text-[12.5px] font-medium tabular-nums whitespace-nowrap shadow-[inset_0_1px_0_#fff6,0_1px_3px_#6e2d410c] transition-colors duration-200 motion-reduce:transition-none ${restartable
        ? "bg-(--accent) text-white hover:bg-(--accent-hover)"
        : "bg-white/85 text-(--accent) hover:bg-white"}`}>
        <div className="absolute inset-0 overflow-hidden rounded-full -z-10">
          <motion.div
            className="size-full origin-left bg-[#F8D4DF]"
            initial={false}
            animate={{ scaleX: phase === "verifying" ? 1 : (percent ?? 0) / 100, opacity: running || phase === "verifying" ? 1 : 0 }}
            transition={{ duration: reduced ? 0 : 0.15, ease: "easeOut" }}
          />
        </div>
        <AnimatePresence initial={false}>
          <motion.span
            aria-hidden="true"
            key={phase}
            initial={{ opacity: 0, y: reduced ? 0 : 2 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: reduced ? 0 : -2 }}
            transition={{ duration: reduced ? 0 : 0.13 }}
            className={`absolute inset-0 inline-flex items-center justify-center gap-1.5 pointer-events-none ${running ? "pr-5" : ""}`}
          >
            {!running && <Icon className="size-3.5" strokeWidth={1.6} />}
            {label}
          </motion.span>
        </AnimatePresence>
        {actionable && (
          <button
            key={phase}
            type="button"
            aria-label={label}
            onClick={() => void (restartable ? restart() : download())}
            className="absolute inset-0 rounded-full"
          />
        )}
        {running ? (
          <>
            <span role="progressbar" aria-label={label} aria-valuenow={percent} aria-valuetext={label} className="sr-only" />
            <div className="absolute right-1 flex">
              <PetalTooltip label={t("topbar.cancelDownload")}>
                <button
                  type="button"
                  onClick={() => void cancel()}
                  aria-label={t("topbar.cancelDownload")}
                  className="size-5 grid place-items-center rounded-full hover:bg-white/80"
                >
                  <X className="size-3.5" strokeWidth={1.6} />
                </button>
              </PetalTooltip>
            </div>
          </>
        ) : <span role="status" className="sr-only">{label}</span>}
      </div>
      <AnimatePresence>
        {warn && unfinished && !blocked && (
          <motion.div
            {...popoverMotion(reduced)}
            role="alert"
            className="absolute z-40 left-0 top-full mt-2 w-60 rounded-[12px] petal-popover px-3 py-2 text-[12px] text-(--ink-body)"
          >
            {t("topbar.updateBlocked")}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

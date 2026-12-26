import React from "react";
import ReactDOM from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { MotionConfig } from "framer-motion";
import { MotionPreference, useMotionPreference } from "./hooks/useReducedMotion";
import { I18nProvider, startupLanguage, useI18n } from "./i18n";
import { isTauriRuntime } from "./lib/platform";
import "./index.css";

// Keep this screen independent of the workspace module graph. A missing
// export in any of those modules prevents even the first React effect.
function StartupFailure() {
  const { t } = useI18n();
  return (
    <main className="petal-shell-bg h-screen grid place-items-center" data-tauri-drag-region>
      <section role="alert" className="petal-popover rounded-[18px] p-5 text-center">
        <h1 className="font-display text-[20px] text-(--ink-primary)">{t("app.startupFailed")}</h1>
        <div className="mt-4 flex justify-center gap-2 text-[13px]">
          {isTauriRuntime() && (
            <button type="button" className="h-8 px-4 rounded-[10px] border border-(--card-border) hover:bg-(--accent-soft)"
              onClick={() => void invoke("quit_app").catch(() => {})}>
              {t("closeModal.quitApp")}
            </button>
          )}
          <button type="button" className="h-8 px-4 rounded-[10px] bg-(--accent) text-white hover:bg-(--accent-hover)"
            onClick={() => window.location.reload()}>
            {t("storage.retry")}
          </button>
        </div>
      </section>
    </main>
  );
}

function MotionRoot({ children }: React.PropsWithChildren) {
  const reduced = useMotionPreference();
  // Motion caches reducedMotion when each element mounts. A live default
  // transition lets a window opened with motion off re-enable it in place.
  return (
    <MotionPreference value={reduced}>
      <MotionConfig transition={reduced ? { duration: 0 } : undefined}>{children}</MotionConfig>
    </MotionPreference>
  );
}

const root = ReactDOM.createRoot(document.getElementById("root") as HTMLElement);
void import("./App").then(
  ({ default: App }) => root.render(
    <React.StrictMode>
      <MotionRoot>
        <App />
      </MotionRoot>
    </React.StrictMode>,
  ),
  () => {
    import.meta.hot?.send("petal:startup-failed");
    root.render(<I18nProvider locale={startupLanguage()}><StartupFailure /></I18nProvider>);
  },
);

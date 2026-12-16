import { platform as getOsPlatform } from "@tauri-apps/plugin-os";

export function isTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    "__TAURI_INTERNALS__" in (window as unknown as Record<string, unknown>)
  );
}

export type HostPlatform = "macos" | "windows" | "linux";

export function detectHostPlatform(): HostPlatform {
  if (isTauriRuntime()) {
    try {
      const os = getOsPlatform();
      if (os === "macos") return "macos";
      if (os === "windows") return "windows";
      return "linux";
    } catch {
      // Fallback to navigator detection if plugin-os call is unavailable
    }
  }

  if (typeof navigator !== "undefined") {
    const ua = navigator.userAgent.toLowerCase();
    if (ua.includes("mac")) return "macos";
    if (ua.includes("win")) return "windows";
  }

  return "linux";
}

export function getModKeyLabel(host: HostPlatform): "Cmd" | "Ctrl" {
  return host === "macos" ? "Cmd" : "Ctrl";
}

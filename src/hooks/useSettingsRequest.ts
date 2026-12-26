import { useLayoutEffect, useRef, useState } from "react";

type State<T> = { status: "idle" | "busy" | "ok" | "failed"; value?: T };

// Both connection tests and model catalogs belong to the key and drawer
// that started them. A late response must not replace a subsequent result.
export function useSettingsRequest<T>(key: string, open: boolean, read: (signal: AbortSignal) => Promise<T>) {
  const request = useRef<AbortController | null>(null);
  const [state, setState] = useState<State<T>>({ status: "idle" });
  useLayoutEffect(() => { setState({ status: "idle" }); }, [key]);
  useLayoutEffect(() => {
    if (!open) setState(prev => prev.status === "busy" ? { ...prev, status: "idle" } : prev);
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [key, open]);

  async function run() {
    if (!open || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setState(prev => ({ ...prev, status: "busy" }));
    const timer = window.setTimeout(() => controller.abort(), 10000);
    try {
      const value = await read(controller.signal);
      controller.signal.throwIfAborted();
      setState({ status: "ok", value });
    } catch {
      if (request.current === controller) setState(prev => ({ ...prev, status: "failed" }));
    } finally {
      clearTimeout(timer);
      if (request.current === controller) request.current = null;
    }
  }

  return { ...state, run };
}

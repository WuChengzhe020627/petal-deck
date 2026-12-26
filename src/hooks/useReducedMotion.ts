import { createContext, useContext, useSyncExternalStore } from "react";

// Motion's own hook snapshots the media query on mount. Follow OS changes
// through one root subscription without remounting editors or active plans.
const preference = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)");
function subscribe(notify: () => void) {
  if (!preference) return () => {};
  preference.addEventListener("change", notify);
  return () => preference.removeEventListener("change", notify);
}
const read = () => !preference || preference.matches;
export const MotionPreference = createContext(false);

export function useMotionPreference() {
  return useSyncExternalStore(subscribe, read, () => true);
}

export function useReducedMotion() {
  return useContext(MotionPreference);
}

// The opener may be temporarily inert or replaced by an inline editor.
// A click or a keyboard step before the next paint takes priority.
export function restoreFocus(find: () => HTMLElement | null | undefined) {
  const before = document.activeElement;
  requestAnimationFrame(() => {
    const current = document.activeElement;
    if (current && current !== before && current !== document.body && !current.closest("[inert]")) return;
    const el = find();
    if (el?.isConnected && !el.closest("[inert]")) el.focus({ preventScroll: true });
  });
}

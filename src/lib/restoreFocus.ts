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

// WebKit can skip native buttons when macOS Keyboard Navigation is off.
// A modal owns its whole Tab sequence, including the steps between its ends.
export function cycleDialogFocus(event: KeyboardEvent, dialog: HTMLElement | null) {
  if (event.key !== "Tab" || event.defaultPrevented || event.isComposing || event.keyCode === 229 || !dialog) return;
  event.preventDefault();
  const controls = Array.from(dialog.querySelectorAll<HTMLElement>('button, input, textarea, [tabindex="0"]'));
  let index = controls.findIndex(el => el === document.activeElement);
  if (index < 0 && event.shiftKey) index = 0;
  // Check only the next candidates. A plan can have hundreds of fields.
  for (let remaining = controls.length; remaining > 0; remaining--) {
    index = (index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length;
    const el = controls[index];
    if (el.tabIndex < 0 || el.matches(":disabled") || el.closest('[inert], [aria-hidden="true"]')) continue;
    el.focus();
    // Hidden inputs cannot take focus. Continue past them without a layout scan.
    if (document.activeElement === el) return;
  }
}

import { observeSize } from "./observeSize";

// Fade as a function of the remaining scroll distance, with no React updates
// per frame. Both gutters are kept clear for the native scrollbars.
function edges(viewport: HTMLElement, isPage = false) {
  const { scrollTop, scrollLeft, clientHeight, clientWidth, scrollHeight, scrollWidth } = viewport;
  const above = Math.max(0, scrollTop);
  const below = scrollHeight - clientHeight - above;
  const left = Math.max(0, scrollLeft);
  const right = scrollWidth - clientWidth - left;
  const canvas = isPage && viewport.classList.contains("petal-canvas");
  const table = viewport.classList.contains("petal-note-table");
  const fade = Math.min(isPage ? 32 : 26, Math.floor(clientHeight / 4));
  const set = (key: string, value: number) => {
    const next = Math.max(0, Math.round(value)) + "px";
    if (viewport.style.getPropertyValue(key) !== next) viewport.style.setProperty(key, next);
  };
  set("--fade-start", isPage ? Math.min(above, fade) : 0);
  set("--fade-end", Math.min(below, fade));
  if (canvas || table) set("--fade-left", Math.min(left, 22));
  set("--fade-right", !isPage || canvas ? Math.min(right, 22) : 0);
  set("--fade-gutter", viewport.offsetHeight - clientHeight);
  set("--fade-side-gutter", viewport.offsetWidth - clientWidth);
  const horizontal = canvas ? left > 1 || right > 1 : !isPage && right > 1;
  viewport.toggleAttribute("data-fade", table ? scrollWidth - clientWidth > 1 :
    below > 1 || (isPage && above > 1) || horizontal);
}

export function tableTabStop(view: HTMLElement) {
  if (view.hasAttribute("data-fade") && !view.isContentEditable) {
    if (view.tabIndex !== 0) view.tabIndex = 0;
  } else view.removeAttribute("tabindex");
}

// Tables can overflow before the first scroll, or fit again when a rail
// closes. Watch both widths, including in replies and static previews.
export function observeTableScroll(view: HTMLDivElement | null) {
  const table = view?.querySelector("table");
  if (!view || !table) return;
  let target: number | undefined;
  const reset = () => { target = undefined; };
  const update = () => edges(view);
  const stop = observeSize([view, table], () => {
    reset();
    edges(view);
    tableTabStop(view);
  });
  const key = (event: KeyboardEvent) => {
    if (event.target !== view || view.isContentEditable || event.defaultPrevented ||
        event.isComposing || event.keyCode === 229 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    // A second keystroke may arrive halfway through the first smooth scroll.
    const next = (target ?? view.scrollLeft) + (event.key === "ArrowRight" ? 88 : -88);
    target = Math.max(0, Math.min(view.scrollWidth - view.clientWidth, next));
    view.scrollTo({ left: target });
  };
  const events = new AbortController();
  const { signal } = events;
  for (const event of ["blur", "wheel", "pointerdown", "touchstart", "scrollend"]) {
    view.addEventListener(event, reset, { passive: true, signal });
  }
  view.addEventListener("scroll", update, { passive: true, signal });
  view.addEventListener("keydown", key, { signal });
  return () => {
    stop();
    events.abort();
  };
}

export function observePageFade(viewport: HTMLElement | null) {
  if (!viewport) return;
  const update = () => edges(viewport, true);
  const observer = new ResizeObserver(update);
  observer.observe(viewport);
  if (viewport.firstElementChild) observer.observe(viewport.firstElementChild);
  viewport.addEventListener("scroll", update, { passive: true });
  update();
  return () => {
    observer.disconnect();
    viewport.removeEventListener("scroll", update);
  };
}

// Card footers and entry lists can change size without a scroll event.
export function observeCardFade(body: HTMLDivElement | null) {
  if (!body) return;
  const selector = ":scope > .petal-scroll, :scope > div > .petal-scroll";
  const update = (viewport: HTMLElement) => edges(viewport);

  const resize = new ResizeObserver((entries) => {
    const dirty = new Set<HTMLElement>();
    for (const { target } of entries) {
      const viewport = target.closest<HTMLElement>(".petal-scroll");
      if (viewport && body.contains(viewport)) dirty.add(viewport);
    }
    dirty.forEach(update);
  });
  const observe = () => {
    body.querySelectorAll<HTMLElement>(selector).forEach((el) => {
      resize.observe(el);
      for (const child of el.children) resize.observe(child);
    });
  };
  observe();
  // A diagram measurement can flush a pending search and remove a
  // shallower target (e.g. the handbook filters) during resize delivery.
  // Release the old targets before their zero-size notifications. Only
  // subscribe to the new layout on the next frame.
  let frame = 0;
  const children = new MutationObserver((changes) => {
    if (changes.some(({ target }) => target === body || target.parentElement === body ||
        (target instanceof HTMLElement && target.classList.contains("petal-scroll")))) {
      resize.disconnect();
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(observe);
    }
  });
  children.observe(body, { childList: true, subtree: true });
  const scroll = ({ target }: Event) => {
    if (target instanceof HTMLElement && target.matches(".petal-scroll:not(.petal-note-table)")) update(target);
  };
  body.addEventListener("scroll", scroll, true);
  return () => {
    cancelAnimationFrame(frame);
    resize.disconnect();
    children.disconnect();
    body.removeEventListener("scroll", scroll, true);
  };
}

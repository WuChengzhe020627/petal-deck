// Fade as a function of the remaining scroll distance, with no React updates
// per frame. Both gutters are kept clear for the native scrollbars.
function edges(viewport: HTMLElement, isPage = false) {
  const { scrollTop, scrollLeft, clientHeight, clientWidth, scrollHeight, scrollWidth } = viewport;
  const above = Math.max(0, scrollTop);
  const below = scrollHeight - clientHeight - above;
  const right = scrollWidth - clientWidth - Math.max(0, scrollLeft);
  const fade = Math.min(isPage ? 32 : 26, Math.floor(clientHeight / 4));
  const set = (key: string, value: number) => {
    const next = Math.max(0, Math.round(value)) + "px";
    if (viewport.style.getPropertyValue(key) !== next) viewport.style.setProperty(key, next);
  };
  set("--fade-start", isPage ? Math.min(above, fade) : 0);
  set("--fade-end", Math.min(below, fade));
  set("--fade-right", isPage ? 0 : Math.min(right, 22));
  set("--fade-gutter", viewport.offsetHeight - clientHeight);
  set("--fade-side-gutter", viewport.offsetWidth - clientWidth);
  viewport.toggleAttribute("data-fade", below > 1 || (isPage ? above > 1 : right > 1));
}

export function observePageFade(viewport: HTMLDivElement | null) {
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
    resize.disconnect();
    body.querySelectorAll<HTMLElement>(selector).forEach((el) => {
      resize.observe(el);
      for (const child of el.children) resize.observe(child);
    });
  };
  observe();
  // A layout observer (e.g. React Flow) can itself commit a DOM change.
  // Re-subscribing synchronously during delivery creates a new resize loop.
  let frame = 0;
  const children = new MutationObserver((changes) => {
    if (changes.some(({ target }) => target === body || target.parentElement === body ||
        (target instanceof HTMLElement && target.classList.contains("petal-scroll")))) {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(observe);
    }
  });
  children.observe(body, { childList: true, subtree: true });
  const scroll = ({ target }: Event) => {
    if (target instanceof HTMLElement && target.classList.contains("petal-scroll")) update(target);
  };
  body.addEventListener("scroll", scroll, true);
  return () => {
    cancelAnimationFrame(frame);
    resize.disconnect();
    children.disconnect();
    body.removeEventListener("scroll", scroll, true);
  };
}

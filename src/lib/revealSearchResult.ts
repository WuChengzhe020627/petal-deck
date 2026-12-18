import type { SearchJump } from "./workspaceSearch";

// Highlight with a DOM range so the editor's document and undo history stay intact.
function firstRange(root: Element, query: string) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: { node: Text; offset: number }[] = [];
  let text = "";
  let previousBlock: Element | null = null;
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const block =
      node.parentElement?.closest("p,li,td,th,pre,h1,h2,h3,div") ?? null;
    if (previousBlock && block !== previousBlock) text += " ";
    previousBlock = block;
    nodes.push({ node, offset: text.length });
    text += node.data;
  }
  const start = text.toLowerCase().indexOf(query.toLowerCase());
  if (start < 0) return;
  const end = start + query.length;
  const range = document.createRange();
  for (const { node, offset } of nodes) {
    const next = offset + node.length;
    if (start >= offset && start < next) range.setStart(node, start - offset);
    if (end <= next) {
      range.setEnd(node, end - offset);
      return range;
    }
  }
}

export function revealSearchResult(
  viewport: HTMLElement,
  jump: SearchJump,
  reduced: boolean | null,
) {
  const behavior = reduced ? "instant" : "smooth";
  const cardId = jump.cardId;
  if (!cardId) {
    viewport.scrollTo({ top: 0, left: 0, behavior });
    return;
  }

  const selector = `[data-card-id="${CSS.escape(cardId)}"]`;
  let target: HTMLElement | null = null;
  const observer = new MutationObserver(reveal);
  function reveal() {
    const card = viewport.querySelector<HTMLElement>(selector);
    // Both the grid and TipTap can mount after the page changes.
    if (
      !card ||
      (card.dataset.cardType === "note" &&
        !card.querySelector(".petal-prosemirror"))
    )
      return;
    observer.disconnect();
    target = card;
    card.dataset.searchCurrent = "true";
    const file =
      jump.mediaId &&
      card.querySelector(`[data-media-id="${CSS.escape(jump.mediaId)}"]`);
    const scroller = card.querySelector<HTMLElement>(".petal-scroll");
    const body = file || scroller;
    const title = card.querySelector("h3.petal-card-title");
    const match =
      (title && firstRange(title, jump.query)) ||
      (body && firstRange(body, jump.query));
    if (match && CSS.highlights)
      CSS.highlights.set("petal-find", new Highlight(match));

    if (match && scroller?.contains(match.startContainer)) {
      // A single paragraph can be taller than its card. Center the hit line
      // inside that card independently of the canvas scroll position.
      const rect = match.getBoundingClientRect();
      const bounds = scroller.getBoundingClientRect();
      const delta =
        rect.top + rect.height / 2 - bounds.top - scroller.clientHeight / 2;
      const top = Math.max(
        0,
        Math.min(
          scroller.scrollTop + delta,
          scroller.scrollHeight - scroller.clientHeight,
        ),
      );
      const left =
        rect.left < bounds.left || rect.right > bounds.right
          ? Math.max(
              0,
              Math.min(
                scroller.scrollLeft + rect.left - bounds.left - 12,
                scroller.scrollWidth - scroller.clientWidth,
              ),
            )
          : scroller.scrollLeft;
      const canvas = viewport.getBoundingClientRect();
      const y = rect.top + scroller.scrollTop - top - canvas.top;
      const x = rect.left + scroller.scrollLeft - left - canvas.left;
      viewport.scrollBy({
        top: y - viewport.clientHeight / 2,
        left: x < 0 || x + rect.width > viewport.clientWidth ? x - 36 : 0,
        behavior,
      });
      scroller.scrollTo({ top, left, behavior });
    } else {
      const input = Array.from(
        card.querySelectorAll<HTMLInputElement>("input[type=text]"),
      ).find((el) => el.value.toLowerCase().includes(jump.query.toLowerCase()));
      (file || input || card).scrollIntoView({
        block: "center",
        inline: "nearest",
        behavior,
      });
    }
  }
  observer.observe(viewport, { childList: true, subtree: true });
  reveal();
  return () => {
    observer.disconnect();
    if (target) delete target.dataset.searchCurrent;
    CSS.highlights?.delete("petal-find");
  };
}

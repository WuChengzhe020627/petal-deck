import { useLayoutEffect, useRef, type RefObject } from "react";
import {
  collectOccurrences,
  outlineHit,
  revealSearchResult,
  type Occurrence,
} from "@/lib/revealSearchResult";
import type { SearchJump } from "@/lib/workspaceSearch";
import { observeSize } from "@/lib/observeSize";
import type { CardRecord } from "@/types/workspace";

// Painting thousands of custom highlights in a single paragraph can cost
// several frames. Keep all occurrences for navigation, but paint dense cards
// in blocks. Only change the registry when a block enters or leaves the view.
function highlightPage(viewport: HTMLElement, matches: Occurrence[], current?: Occurrence) {
  if (!CSS.highlights) return;
  if (matches.length <= 256) {
    const highlight = new Highlight();
    for (const hit of matches) if (hit.range) highlight.add(hit.range);
    if (current?.range) highlight.add(current.range);
    CSS.highlights.set("petal-find", highlight);
    return;
  }
  const blocks: { card: HTMLElement; ranges: Range[] }[] = [];
  for (const { card, range } of matches) {
    if (!range) continue;
    const last = blocks.at(-1);
    if (last?.card === card && last.ranges.length < 64) last.ranges.push(range);
    else blocks.push({ card, ranges: [range] });
  }

  let painted: typeof blocks | null = null;
  function update() {
    const bounds = viewport.getBoundingClientRect();
    let measured: HTMLElement | undefined;
    let top = 0;
    let bottom = 0;
    const visible = blocks.filter(({ card, ranges }) => {
      if (card !== measured) {
        measured = card;
        const box = card.getBoundingClientRect();
        top = Math.max(box.top, bounds.top);
        bottom = Math.min(box.bottom, bounds.bottom);
      }
      if (top >= bottom) return false;
      // Only rich notes guarantee that matches follow vertical reading order.
      if (card.dataset.cardType !== "note") return true;
      return ranges[0].getBoundingClientRect().top <= bottom &&
        ranges.at(-1)!.getBoundingClientRect().bottom >= top;
    });
    if (painted?.length === visible.length && painted.every((b, i) => b === visible[i])) return;
    painted = visible;
    const highlight = new Highlight();
    if (current?.range) highlight.add(current.range);
    for (const block of visible) for (const range of block.ranges) highlight.add(range);
    CSS.highlights.set("petal-find", highlight);
  }
  update();
  return update;
}

export function usePageFind(
  ref: RefObject<HTMLElement | null>,
  cards: CardRecord[],
  pageId: string | undefined,
  editing: boolean,
  term: string,
  jump: SearchJump | null,
  onFind: (count: { current: number; total: number }) => void,
  reduced: boolean | null,
) {
  const cursor = useRef({ term: "", pageId, index: 0, handled: null as SearchJump | null });
  useLayoutEffect(() => {
    const viewport = ref.current;
    if (!viewport) return;
    const state = cursor.current;
    const reset = state.term !== term || state.pageId !== pageId;
    if (reset) Object.assign(state, { term, pageId, index: 0, handled: null });
    if (!term) {
      if (reset) onFind({ current: 0, total: 0 });
      if (jump?.cardId && !jump.query && jump.pageId === pageId && jump !== state.handled) {
        const card = Array.from(viewport.querySelectorAll<HTMLElement>("article[data-card-id]"))
          .find(el => el.dataset.cardId === jump.cardId);
        if (card) {
          state.handled = jump;
          const target = Array.from(card.querySelectorAll<HTMLElement>("[data-media-id]"))
            .find(el => el.dataset.mediaId === jump.mediaId) ?? card;
          revealSearchResult(viewport, { card, target }, reduced);
          card.getAnimations().filter(a => a.id === "petal-source").forEach(a => a.cancel());
          const rose = "0 0 0 2px var(--accent), 0 0 18px #c2436b35";
          card.animate(reduced ? [{ boxShadow: rose }, { boxShadow: rose }] : [
            { boxShadow: "none" }, { boxShadow: rose, offset: 0.2 }, { boxShadow: "none" },
          ], { duration: 1500, id: "petal-source", easing: "ease-out" });
        }
      }
      return;
    }

    const layer = document.createElement("div");
    layer.setAttribute("aria-hidden", "true");
    layer.inert = true;
    layer.className = "petal-find-layer";
    document.body.append(layer);
    const outline = document.createElement("div");
    outline.className = "petal-find-outline";
    let current: Occurrence | undefined;
    let updateHighlights: (() => void) | undefined;
    let dirty = false;
    let mirrors: Array<() => void> = [];
    let frame = 0;
    let rebuildFrame = 0;
    let settle = 0;
    let followUntil = 0;
    let initial = reset;

    function paint() {
      frame = 0;
      mirrors.forEach((position) => position());
      if (dirty) {
        updateHighlights?.();
        dirty = false;
      }
      if (current) outlineHit(current, outline);
      if (performance.now() < followUntil) frame = requestAnimationFrame(paint);
    }
    const reposition = () => {
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const remeasure = () => {
      dirty = true;
      reposition();
    };
    const follow = () => {
      followUntil = performance.now() + 350;
      remeasure();
    };

    function scan() {
      const matches: Occurrence[] = [];
      mirrors = [];
      layer.replaceChildren(outline);
      const articles = Array.from(viewport!.querySelectorAll<HTMLElement>("article[data-card-id]"));
      const byId = new Map(articles.map((el) => [el.dataset.cardId, el]));
      for (const card of [...cards].sort((a, b) => a.y - b.y || a.x - b.x)) {
        const article = byId.get(card.id);
        if (!article) continue;
        const result = collectOccurrences(article, term, layer);
        for (const match of result.matches) matches.push(match);
        mirrors.push(...result.mirrors);
      }
      // A file excerpt represents all matches in the document. Keep just one
      // target per file, even for a very common word in a large PDF.
      const total = matches.reduce((sum, match) => sum + (match.fileCount ?? 1), 0);
      const pending = jump && jump.pageId === pageId && jump !== state.handled;
      const selected = jump?.pageId === pageId && jump?.revealTerm;
      let focus: Occurrence | undefined;
      let reveal = initial;
      if (pending && jump.step && total) {
        state.index = state.index < 0 && jump.step === -1 ? total - 1 :
          (state.index + jump.step + total) % total;
        state.handled = jump;
        reveal = true;
      } else if ((pending || selected) && jump?.cardId) {
        const index = matches.findIndex(
          (hit) =>
            hit.card.dataset.cardId === jump.cardId &&
            (!jump.mediaId ||
              hit.target.closest<HTMLElement>("[data-media-id]")?.dataset.mediaId === jump.mediaId),
        );
        if (index !== -1) {
          state.index = matches
            .slice(0, index)
            .reduce((sum, match) => sum + (match.fileCount ?? 1), 0);
          reveal = jump !== state.handled;
          state.handled = jump;
        } else if (selected) {
          // Reveal only one word inside the chosen card. It is not another
          // literal occurrence, even if other cards do match the full phrase.
          state.index = -1;
          const card = byId.get(jump.cardId);
          const root = jump.mediaId
            ? Array.from(card?.querySelectorAll<HTMLElement>("[data-media-id]") ?? [])
              .find(el => el.dataset.mediaId === jump.mediaId)
            : card;
          if (card && root) {
            const found = collectOccurrences(card, selected, layer, root);
            focus = found.matches[0];
            mirrors.push(...found.mirrors);
          }
          reveal = jump !== state.handled;
          if (focus) state.handled = jump;
        } else {
          // The selected card may still be mounting its editor or document.
          reveal = false;
        }
      } else if (pending && !jump.step) {
        viewport!.scrollTo({ top: 0, left: 0, behavior: reduced ? "instant" : "smooth" });
        state.handled = jump;
        reveal = false;
      }

      if (!selected || state.index >= 0) state.index = Math.max(0, Math.min(state.index, total - 1));
      let relative = state.index;
      current = state.index < 0 ? focus : matches.find((match) => {
        if (relative < (match.fileCount ?? 1)) return true;
        relative -= match.fileCount ?? 1;
        return false;
      });
      updateHighlights = highlightPage(viewport!, matches, current);
      onFind({ current: current ? state.index + 1 : 0, total });
      if (current) {
        initial = false;
        if (current.fileCount !== undefined) {
          current.target.dataset.fileActive = "true";
          if (current.fileCount)
            current.target.dispatchEvent(new CustomEvent("petal:excerpt", { detail: relative }));
        }
        if (reveal) {
          revealSearchResult(viewport!, current, reduced);
          // A disclosure may still be opening or a diagram measuring its nodes.
          if (!reduced && current.target.closest("li, [data-file-matches]")) {
            clearTimeout(settle);
            settle = window.setTimeout(() => {
              if (current) revealSearchResult(viewport!, current, reduced);
            }, 230);
          }
        }
      } else {
        outline.hidden = true;
      }
      follow();
    }

    // React Flow and TipTap mount asynchronously. Only observe content, never
    // the highlight layer or transient transform changes.
    const observer = new MutationObserver(() => {
      if (!rebuildFrame)
        rebuildFrame = requestAnimationFrame(() => {
          rebuildFrame = 0;
          scan();
        });
    });
    observer.observe(viewport, { childList: true, characterData: true, subtree: true });
    const stopObserving = observeSize(viewport, follow);
    window.addEventListener("scroll", remeasure, true);
    viewport.addEventListener("transitionend", remeasure);
    viewport.addEventListener("transitionrun", follow);
    viewport.addEventListener("pointermove", reposition);
    scan();
    return () => {
      observer.disconnect();
      stopObserving();
      window.removeEventListener("scroll", remeasure, true);
      viewport.removeEventListener("transitionend", remeasure);
      viewport.removeEventListener("transitionrun", follow);
      viewport.removeEventListener("pointermove", reposition);
      window.clearTimeout(settle);
      cancelAnimationFrame(frame);
      cancelAnimationFrame(rebuildFrame);
      CSS.highlights?.delete("petal-find");
      viewport
        .querySelectorAll<HTMLElement>("[data-file-active]")
        .forEach((node) => delete node.dataset.fileActive);
      layer.remove();
      viewport.querySelectorAll<HTMLElement>(".truncate").forEach((node) => {
        if (node.scrollLeft) node.scrollLeft = 0;
      });
    };
  }, [ref, cards, pageId, editing, term, jump, onFind, reduced]);
}

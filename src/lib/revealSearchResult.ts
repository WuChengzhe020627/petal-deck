type Field = HTMLInputElement | HTMLTextAreaElement;

export interface Occurrence {
  target: HTMLElement;
  card: HTMLElement;
  range?: Range;
  fileCount?: number;
  field?: Field;
}

type Piece = { node: Text | HTMLElement; offset: number };
const noteBlock = 'p,li,h1,h2,h3,pre,div[data-petal-math="block"]';

// An inline emphasis boundary is not a word boundary. Map the literal substring
// back onto text nodes without modifying TipTap content or the user's selection.
export function collectOccurrences(
  card: HTMLElement, term: string, mirrorLayer: HTMLElement, firstWithin?: HTMLElement,
) {
  const pattern = new RegExp(
    term
      .replace(/[.*+?^$()|[\]\\]/g, "\\$&")
      .split(" ")
      .join("\\s+"),
    "giu",
  );
  const matches: Occurrence[] = [];
  const mirrors: Array<() => void> = [];
  let pieces: Piece[] = [];
  let block: Element | null = null;
  let text = "";

  function flush(field?: Field) {
    if (firstWithin && matches.length) return;
    let piece = 0;
    for (const hit of text.matchAll(pattern)) {
      const start = hit.index;
      const end = start + hit[0].length;
      const range = document.createRange();
      while (pieces[piece + 1]?.offset <= start) piece++;
      const first = pieces[piece].node;
      if (first instanceof Text) range.setStart(first, start - pieces[piece].offset);
      else range.setStartBefore(first);
      while (pieces[piece + 1]?.offset < end) piece++;
      const last = pieces[piece].node;
      if (last instanceof Text) range.setEnd(last, end - pieces[piece].offset);
      else range.setEndAfter(last);
      const target = field ?? (first instanceof Text ? first.parentElement! : first);
      matches.push({ card, target, range, field });
      if (firstWithin) break;
    }
    pieces = [];
    text = "";
  }

  function scan(node: Node) {
    if (firstWithin && matches.length) return;
    // KaTeX has separate visual and accessible subtrees. Match the source
    // once and highlight the entire atom for a hit inside a formula.
    if (node instanceof Text || (node instanceof HTMLElement && node.dataset.latex != null)) {
      const parent = node instanceof Text ? node.parentElement! : node;
      const container =
        parent.closest(".petal-prosemirror") ??
        parent.closest(".block,div,p,li,td,th,pre,h1,h2,h3,button,[data-find-text]");
      if (container !== block) flush();
      block = container;
      if (
        text &&
        parent.closest(".petal-prosemirror") &&
        blockOf(pieces.at(-1)?.node) !== parent.closest(noteBlock)
      )
        text += " ";
      pieces.push({ node, offset: text.length });
      text += node instanceof Text ? node.data : node.dataset.latex;
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    if (node.matches("[inert],[data-find-ignore],.petal-popover,.petal-prosemirror label")) return;
    if (node.matches("button:not([data-find-text])")) {
      node.querySelectorAll("[data-find-text]").forEach(scan);
      return;
    }
    if (node.matches(".react-flow") && !node.closest("[data-find-text]")) {
      node.querySelectorAll("[data-find-text]").forEach(scan);
      return;
    }
    if (node.dataset.fileMatches) {
      flush();
      const fileCount = Number(node.dataset.fileMatches);
      // A word-only excerpt belongs solely to the selected card's focus.
      if (firstWithin ? !matches.length && fileCount === 0 : fileCount > 0)
        matches.push({ card, target: node, fileCount });
      return;
    }
    if (node instanceof HTMLBRElement) {
      if (text) text += " ";
      return;
    }
    if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) {
      flush();
      if (firstWithin && matches.length) return;
      if (node.type !== "text" && node.type !== "textarea") return;
      if (!pattern.test(node.value)) return;
      pattern.lastIndex = 0;
      // Form values have no DOM text nodes. Mirror only matching fields, with
      // transparent non-matches, in an inert overlay clipped to the scroller.
      const mirror = document.createElement("div");
      const style = getComputedStyle(node);
      for (const property of [
        "font",
        "font-variation-settings",
        "line-height",
        "letter-spacing",
        "text-align",
        "padding",
        "white-space",
        "overflow-wrap",
        "word-break",
        "direction",
      ]) {
        mirror.style.setProperty(property, style.getPropertyValue(property));
      }
      mirror.className = "petal-find-mirror";
      if (node instanceof HTMLInputElement) mirror.style.whiteSpace = "pre";
      const part = document.createTextNode(node.value);
      mirror.append(part);
      mirrorLayer.append(mirror);
      const position = () => {
        const box = node.getBoundingClientRect();
        mirror.style.left = box.left + "px";
        mirror.style.top = box.top + "px";
        mirror.style.width = box.width + "px";
        mirror.style.height = box.height + "px";
        mirror.scrollLeft = node.scrollLeft;
        mirror.scrollTop = node.scrollTop;
        clipToScroller(mirror, box, node);
      };
      mirrors.push(position);
      position();
      pieces = [{ node: part, offset: 0 }];
      text = node.value;
      flush(node);
      return;
    }
    node.childNodes.forEach(scan);
  }

  function blockOf(node?: Text | HTMLElement) {
    return (node instanceof Text ? node.parentElement : node)?.closest(noteBlock);
  }

  scan(firstWithin ?? card);
  flush();
  return { matches, mirrors };
}

// Wide tables add a horizontal scroll container inside the note's own viewport.
function scrollParents(target: HTMLElement) {
  const clips: HTMLElement[] = [];
  let current = target.parentElement;
  while (current) {
    const scroller = current.closest<HTMLElement>(".petal-scroll,.petal-canvas");
    if (!scroller) break;
    clips.push(scroller);
    if (scroller.classList.contains("petal-canvas")) break;
    current = scroller.parentElement;
  }
  return clips;
}

function clipToScroller(el: HTMLElement, box: DOMRect, target: HTMLElement) {
  const inset = [0, 0, 0, 0];
  for (const clip of scrollParents(target)) {
    const rect = clip.getBoundingClientRect();
    inset[0] = Math.max(inset[0], rect.top - box.top);
    inset[1] = Math.max(inset[1], box.right - rect.right);
    inset[2] = Math.max(inset[2], box.bottom - rect.bottom);
    inset[3] = Math.max(inset[3], rect.left - box.left);
  }
  el.style.clipPath = "inset(" + inset.join("px ") + "px)";
}

export function outlineHit(hit: Occurrence, outline: HTMLElement) {
  const { target, range, field } = hit;
  const rect = range?.getBoundingClientRect();
  if (!rect || !rect.height || !rect.width) {
    outline.hidden = true;
    return;
  }
  const box = new DOMRect(rect.left - 2, rect.top - 1, rect.width + 4, rect.height + 2);
  if (field) {
    const bounds = field.getBoundingClientRect();
    box.x = Math.max(box.x, bounds.x);
    box.y = Math.max(box.y, bounds.y);
    box.width = Math.min(box.width, bounds.right - box.x);
    box.height = Math.min(box.height, bounds.bottom - box.y);
  }
  outline.hidden = box.width <= 0 || box.height <= 0;
  Object.assign(outline.style, {
    top: box.top + "px",
    left: box.left + "px",
    width: box.width + "px",
    height: box.height + "px",
  });
  clipToScroller(outline, box, target);
}

export function revealSearchResult(
  viewport: HTMLElement,
  hit: Occurrence,
  reduced: boolean | null,
) {
  const { target, range, field } = hit;
  const behavior = reduced ? "instant" : "smooth";
  if (target.closest(".react-flow")) {
    target.dispatchEvent(new CustomEvent("petal:find", { bubbles: true }));
    hit.card.scrollIntoView({ block: "center", inline: "nearest", behavior });
    return;
  }
  if (range && target.classList.contains("truncate")) {
    target.scrollLeft +=
      range.getBoundingClientRect().left - target.getBoundingClientRect().left - 8;
  }
  const rect = range?.getBoundingClientRect() ?? target.getBoundingClientRect();
  let x = rect.x + rect.width / 2;
  let y = rect.y + rect.height / 2;
  // Scroll inner fields and cards independently. A single paragraph may be
  // many times taller than its viewport.
  for (const scroller of new Set([
    field,
    ...scrollParents(target),
    viewport,
  ])) {
    if (!scroller) continue;
    const bounds = scroller.getBoundingClientRect();
    const left = scroller.scrollLeft;
    const top = scroller.scrollTop;
    const dx = x - bounds.left - scroller.clientWidth / 2;
    const dy = y - bounds.top - scroller.clientHeight / 2;
    const nextLeft = Math.max(0, Math.min(left + dx, scroller.scrollWidth - scroller.clientWidth));
    const nextTop = Math.max(0, Math.min(top + dy, scroller.scrollHeight - scroller.clientHeight));
    x -= nextLeft - left;
    y -= nextTop - top;
    scroller.scrollTo({ left: nextLeft, top: nextTop, behavior });
  }
}

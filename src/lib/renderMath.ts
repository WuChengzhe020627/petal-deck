import katex from "katex";
import "katex/dist/katex.min.css";

// Keep TeX in the document. Typeset only into a view, never into saved
// HTML, the search index, a model request, or an editable document subtree.
export function renderMath(el: HTMLElement, source: string, display: boolean) {
  el.classList.add("petal-math");
  el.dataset.petalMath = display ? "block" : "inline";
  el.classList.add("petal-scroll");
  delete el.dataset.mathFallback;
  try {
    if (source.length > 8192 || [...source].length > 4096 || !source.trim()) throw new TypeError();
    katex.render(source, el, {
      displayMode: display, throwOnError: true, trust: false,
      strict: "ignore", maxSize: 8, maxExpand: 500,
    });
  } catch {
    // KaTeX's error UI uses a native title and includes the source. A text
    // node also keeps unsupported commands available for correction.
    el.textContent = source;
    el.dataset.mathFallback = "";
  }
}

import "katex/dist/katex.min.css";

type Typesetter = typeof import("katex").default;
let engine: Typesetter | undefined;
let loading: Promise<Typesetter | undefined> | undefined;

// Start fetching the local module on edit intent, before a paste or slash
// command. Plain reading and search never need to load the typesetter.
export function warmMath() {
  return loading ??= import("katex").then(module => engine = module.default, () => {
    loading = undefined;
    return undefined;
  });
}

// Keep TeX in the document. Typeset only into a view, never into saved
// HTML, the search index, a model request, or an editable document subtree.
export function renderMath(el: HTMLElement, source: string, display: boolean) {
  el.classList.add("petal-math", "petal-scroll");
  el.dataset.petalMath = display ? "block" : "inline";
  delete el.dataset.mathFallback;
  delete el.dataset.mathPending;

  function typeset(katex?: Typesetter) {
    if (katex) {
      try {
        katex.render(source, el, {
          displayMode: display, throwOnError: true, trust: false,
          strict: "ignore", maxSize: 8, maxExpand: 500,
        });
        return;
      } catch { /* Unsupported TeX remains editable as literal text. */ }
    }
    // KaTeX's own error UI includes a native title.
    el.textContent = source;
    el.dataset.mathFallback = "";
  }

  if (source.length > 8192 || [...source].length > 4096 || !source.trim()) return typeset();
  if (engine) return typeset(engine);
  // Reserve a line on cold reads. A newer edit may reuse this element or
  // discard it completely before the module arrives.
  el.textContent = "";
  el.dataset.mathPending = source;
  void warmMath().then(katex => {
    if (el.dataset.mathPending !== source || !el.isConnected) return;
    delete el.dataset.mathPending;
    typeset(katex);
  });
}

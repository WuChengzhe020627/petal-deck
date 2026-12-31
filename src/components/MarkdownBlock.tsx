import { createElement, Fragment, memo, useLayoutEffect, useMemo, useRef, type CSSProperties, type ReactNode } from "react";
import { citationParts } from "@/lib/chat";
import { observeTableScroll } from "@/lib/cardFade";
import { parseFragment, type RichNode } from "@/lib/noteMarkup";
import { renderMath } from "@/lib/renderMath";

const Formula = memo(function Formula({ source, display }: { source: string; display: boolean }) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => renderMath(ref.current!, source, display), [source, display]);
  return createElement(display ? "div" : "span", { ref });
});

type Citation = (id: string) => ReactNode;

function nodes(content: RichNode[], citation?: Citation): ReactNode {
  return content.map((node, index) => {
    if (typeof node === "string") {
      if (!citation || !node.includes("[")) return node;
      return citationParts(node).map((part, n) => typeof part === "string" ? part :
        <Fragment key={n}>{citation(part.id)}</Fragment>);
    }
    const { tag, children } = node;
    if (tag === "span" || tag === "div")
      return <Formula key={index} source={String(children[0])} display={tag === "div"} />;
    const element = createElement(tag, { key: index },
      children.length ? nodes(children, tag === "code" ? undefined : citation) : undefined);
    if (tag !== "table") return element;
    const body = children[0];
    const first = typeof body !== "string" && body.children[0];
    const columns = first && typeof first !== "string" ? first.children.length : 1;
    return (
      <div key={index} ref={observeTableScroll} className="petal-note-table petal-scroll"
        style={{ "--petal-columns": columns } as CSSProperties}>
        {element}
      </div>
    );
  });
}

// Build React elements from the allowlisted tree. A changing tail preserves
// the DOM (including native selection and table scroll) of completed blocks.
export const MarkdownBlock = memo(function MarkdownBlock({ html, citation }: {
  html: string;
  citation?: Citation;
}) {
  const tree = useMemo(() => parseFragment(html), [html]);
  return nodes(tree, citation);
});

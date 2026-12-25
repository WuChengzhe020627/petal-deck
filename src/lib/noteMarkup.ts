// The only markup a proposal can add. Parse the same language as the native
// validator, without a browser HTML parser's error recovery or implicit tags.
export type RichNode = string | { tag: string; children: RichNode[] };

export function encodeText(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll("\u00a0", "&nbsp;");
}

function requireValid(condition: unknown): asserts condition {
  if (!condition) throw new TypeError();
}

const blocks = new Set(["p", "h1", "h2", "h3", "ul", "ol", "blockquote", "pre", "hr", "table", "div"]);
const marks = new Set(["strong", "em", "s", "code", "br", "span"]);

function checkChildren(tag: string, children: RichNode[]) {
  const names = children.map(child => typeof child === "string" ? "#" : child.tag);
  switch (tag) {
    case "root":
    case "li":
    case "blockquote":
      requireValid(names.every(name => blocks.has(name)));
      if (tag !== "root") requireValid(names.length && (tag !== "li" || names[0] === "p"));
      break;
    case "ul":
    case "ol":
      requireValid(names.length && names.every(name => name === "li"));
      break;
    case "table":
      requireValid(names.length === 1 && names[0] === "tbody");
      break;
    case "tbody": {
      requireValid(names.length && names.length <= 512);
      let width = 0;
      for (const [i, row] of children.entries()) {
        requireValid(typeof row !== "string" && row.tag === "tr");
        if (!i) width = row.children.length;
        requireValid(width && width <= 32 && width === row.children.length);
        requireValid(row.children.every(c => typeof c !== "string" && c.tag === (i ? "td" : "th")));
      }
      break;
    }
    case "tr":
      requireValid(names.every(name => name === "td" || name === "th"));
      break;
    case "th":
    case "td":
      requireValid(names.length === 1 && names[0] === "p");
      break;
    case "pre":
      requireValid(names.length === 1 && names[0] === "code");
      break;
    case "code":
      requireValid(names.every(name => name === "#"));
      break;
    case "div":
    case "span": {
      const value = children[0];
      requireValid(children.length === 1 && typeof value === "string" &&
        /[^\p{White_Space}\p{C}]/u.test(value) && [...value].length <= 4096);
      break;
    }
    default:
      requireValid(names.every(name => name === "#" || marks.has(name)));
  }
}

export function parseFragment(html: string, inline = false): RichNode[] {
  const stack = [{ tag: inline ? "inline" : "root", children: [] as RichNode[] }];
  requireValid(!/[\0\p{Cs}]/u.test(html));
  for (const [part] of html.matchAll(/<[^<>]*>|[^<]+|</g)) {
    const parent = stack.at(-1)!;
    if (part[0] !== "<") {
      const value = part.replaceAll("&lt;", "<").replaceAll("&gt;", ">")
        .replaceAll("&nbsp;", "\u00a0").replaceAll("&amp;", "&");
      requireValid(encodeText(value) === part.replaceAll("\u00a0", "&nbsp;"));
      parent.children.push(value);
    } else if (part.startsWith("</")) {
      requireValid(stack.length > 1 && part === "</" + parent.tag + ">");
      checkChildren(parent.tag, parent.children);
      stack.pop();
    } else {
      const tag = part === '<span data-petal-math="inline">' ? "span"
        : part === '<div data-petal-math="block">' ? "div" : part.slice(1, -1);
      requireValid((blocks.has(tag) || marks.has(tag) || ["tbody", "tr", "td", "th", "li"].includes(tag)) &&
        part.endsWith(">") &&
        part !== "<div>" && part !== "<span>" && stack.length <= 32);
      const node = { tag, children: [] as RichNode[] };
      parent.children.push(node);
      if (tag !== "br" && tag !== "hr") stack.push(node);
    }
  }
  requireValid(stack.length === 1);
  const root = stack[0];
  checkChildren(root.tag, root.children);
  if (inline) requireValid(!/[\r\n]|<br>/.test(html) && /[^\p{White_Space}\p{C}]/u.test(plainText(root.children)));
  return root.children;
}

export function plainText(nodes: RichNode[]): string {
  return nodes.map(node => typeof node === "string" ? node : plainText(node.children)).join("");
}

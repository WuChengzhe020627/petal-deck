import { cardHints, pageLabels } from "./pageLabels";
import { folderPath } from "./folders";
import type {
  AccordionCardData,
  BookmarkCardData,
  FlowchartCardData,
  MetricCardData,
  TimelineCardData,
  CardRecord,
  DirectoryCardData,
  MediaCardData,
  MediaItem,
  NoteCardData,
  PageRecord,
  SpaceRecord,
  TableCardData,
} from "@/types/workspace";
import type { AssetSnippet } from "./assetSearch";
import { tableStatus } from "./tableStatus";
import { orderedTiles } from "./tiles";
import { zhCN } from "@/i18n/zh-CN";

interface SearchLocation {
  spaceId: string;
  pageId: string;
  cardId?: string;
  mediaId?: string;
  // For an all-words result, reveal one real hit without changing page find.
  revealTerm?: string;
}

export type SearchRanks = Map<string, { order: number; exact: boolean }>;

// Keep in sync with DbState::search_card_matches. Preserve literal operator
// searches and bound the work for large pasted passages.
export function searchWords(term: string) {
  if (!term.includes(" ") || /["*]/.test(term)) return [];
  const words = new Set<string>();
  for (const [word] of term.matchAll(/\S+/g)) {
    if (["and", "or", "not", "near"].includes(word)) return [];
    words.add(word);
    if (words.size > 16) return [];
  }
  return words.size > 1 ? [...words] : [];
}

export interface SearchResult extends SearchLocation {
  title: string;
  path: string[];
  hint?: string;
  excerpt?: string;
  documents?: MediaItem[];
}

export interface SearchJump extends SearchLocation {
  query: string;
  step?: 1 | -1;
}

function field(text: string, mediaId?: string) {
  const value = text.replace(/\s+/g, " ").trim();
  return { value, lower: value.toLowerCase(), mediaId };
}

// Card data is immutable. Formatting a query must not reparse every rich note.
const cachedFields = new WeakMap<
  CardRecord["data"],
  ReturnType<typeof field>[]
>();

const chineseTables = new WeakMap<CardRecord["data"], ReturnType<typeof field>[]>();
export function cardFields(card: CardRecord, locale = "en") {
  const localized = locale === "zh-CN" && card.type === "table";
  const cache = localized ? chineseTables : cachedFields;
  const cached = cache.get(card.data);
  if (cached) return cached;
  const fields: ReturnType<typeof field>[] = [];
  switch (card.type) {
    case "note": {
      // An inert template decodes entities and preserves words split by inline marks.
      const template = document.createElement("template");
      template.innerHTML = (card.data as NoteCardData).html ?? "";
      template.content
        .querySelectorAll("p,br,h1,h2,h3,li,pre,th,td")
        .forEach((el) => el.after(" "));
      template.content.querySelectorAll("[data-petal-math]").forEach(el => {
        el.before(" ");
        el.after(" ");
      });
      fields.push(field(template.content.textContent ?? ""));
      break;
    }
    case "table": {
      const { columns, rows } = card.data as TableCardData;
      for (const column of columns) fields.push(field(column.label));
      for (const row of rows) {
        for (const column of columns) {
          const value = row.cells[column.id] ?? "";
          if (column.kind === "status") {
            const status = tableStatus(value, column);
            fields.push(field(localized && status ? zhCN.tableCard.statusOptions[status] : value));
          } else fields.push(field(value));
        }
      }
      break;
    }
    case "directory":
      for (const entry of (card.data as DirectoryCardData).entries) {
        if (entry.label && entry.label !== entry.primary) fields.push(field(entry.label));
        fields.push(
          field(entry.primary),
          field(entry.secondary ?? ""),
          field(entry.tag ?? ""),
        );
      }
      break;
    case "flowchart": {
      const { nodes, edges } = card.data as FlowchartCardData;
      for (const item of [...nodes, ...edges]) fields.push(field(item.label));
      break;
    }
    case "timeline":
      for (const e of (card.data as TimelineCardData).events)
        fields.push(field(e.date), field(e.title), field(e.detail));
      break;
    case "accordion":
      for (const e of (card.data as AccordionCardData).entries)
        fields.push(field(e.category), field(e.title), field(e.detail), field(e.source));
      break;
    case "metric": {
      const data = card.data as MetricCardData;
      for (const { value: m } of orderedTiles(data))
        fields.push(field(m.value), field(m.label), field(m.caption), field(m.citation));
      break;
    }
    case "bookmark": {
      const data = card.data as BookmarkCardData;
      for (const { value: link } of orderedTiles(data))
        fields.push(field(link.title), field(link.url), field(link.note));
      break;
    }
    case "media":
      for (const item of (card.data as MediaCardData).items) {
        fields.push(field(item.name, item.id));
      }
      break;
  }
  cache.set(card.data, fields);
  return fields;
}

function excerpt(hit: ReturnType<typeof field>, term: string) {
  const offset = hit.lower.indexOf(term);
  const boundary = hit.value.indexOf(" ", offset - 23);
  const start = offset < 24 ? 0 :
    boundary >= 0 && boundary < offset - 10 ? boundary + 1 : offset - 16;
  return (start ? "…" : "") + hit.value.slice(start, offset + term.length + 54);
}

function documentHit(items: MediaItem[], files?: Map<string, AssetSnippet>, word?: string) {
  for (const item of items) {
    const file = files?.get(item.assetId ?? item.id);
    const hit = word ? file?.words?.get(word) : file;
    if (hit && (word || hit.count)) {
      return { mediaId: item.id, excerpt: (hit.leading ? "…" : "") + hit.text };
    }
  }
}

export function searchWorkspace(
  spaces: SpaceRecord[],
  pages: PageRecord[],
  cards: CardRecord[],
  query: string,
  activePageId: string,
  indexed?: SearchRanks | null,
  files?: Map<string, AssetSnippet>,
  locale = "en",
): SearchResult[] {
  const term = query.toLowerCase();
  if (!term) return [];
  const words = searchWords(term);

  const spaceById = new Map(spaces.map((space) => [space.id, space]));
  const pageById = pageLabels(pages, locale);
  const paths = new Map<string, string[]>();
  const firstPages = new Map<string, PageRecord>();
  const repeated: PageRecord[] = [];
  const matches: Array<{ result: SearchResult; rank: number }> = [];

  function collect(result: SearchResult, card?: CardRecord) {
    const title = result.title.replace(/\s+/g, " ").toLowerCase();
    const index = title.indexOf(term);
    const exactPage = !card && result.path.length &&
      pageById.get(result.pageId)?.page.title.trim().toLowerCase() === term;
    if (index >= 0) {
      const rank = exactPage || title === term ? 0 : index === 0 ? 1 : 2;
      matches.push({ result, rank });
      return;
    }
    if (!card && result.path.slice(1).some(name => name.toLowerCase().includes(term))) {
      matches.push({ result, rank: 3 });
      return;
    }
    const indexedHit = card && indexed?.get(card.id);
    // SQLite stores canonical status codes. Also search translated table text
    // across pages without changing the stored value or rebuilding the index.
    const searchBody = card && (indexed === undefined || card.pageId === activePageId ||
      !!indexedHit || (locale === "zh-CN" && card.type === "table"));
    const fields = searchBody ? cardFields(card, locale) : [];
    const hit = fields.find(part => part.lower.includes(term));
    if (hit) {
      result.excerpt = excerpt(hit, term);
      result.mediaId = hit.mediaId;
      matches.push({ result, rank: 3 });
      return;
    }
    const items = searchBody && card.type === "media" && files
      ? (card.data as MediaCardData).items : [];
    const exact = documentHit(items, files);
    const remote = items.length && card?.pageId !== activePageId ? indexedHit : undefined;
    if (exact || remote?.exact) {
      if (exact) Object.assign(result, exact);
      else result.documents = items;
      matches.push({ result, rank: 3 });
      return;
    }

    // All words must belong to this one result. Paths, neighboring cards and
    // dashboard hints are never part of a card's searchable content.
    if (!words.length) return;
    const body = words.filter(word => !title.includes(word));
    if (!body.length) {
      result.revealTerm = words[0];
      matches.push({ result, rank: 4 });
      return;
    }
    if (!searchBody) return;
    let first: ReturnType<typeof field> | undefined;
    for (const word of body) {
      const part = fields.find(part => part.lower.includes(word));
      if (part) {
        first ??= part;
        continue;
      }
      // An indexed remote file only needs an excerpt once its row is visible.
      if (remote) {
        result.documents = items;
        result.revealTerm = word;
        break;
      }
      const file = documentHit(items, files, word);
      if (!file) return;
      if (!result.revealTerm) Object.assign(result, file, { revealTerm: word });
    }
    if (!result.revealTerm && first) {
      result.excerpt = excerpt(first, body[0]);
      result.mediaId = first.mediaId;
      result.revealTerm = body[0];
    }
    matches.push({ result, rank: 5 });
  }

  for (const page of pages) {
    const space = spaceById.get(page.spaceId);
    if (!space) continue;
    const first = firstPages.get(space.id);
    if (!first || first.orderIndex > page.orderIndex)
      firstPages.set(space.id, page);
    const path = [space.name, ...folderPath(space, page)];
    const { label, duplicate } = pageById.get(page.id)!;
    paths.set(page.id, [...path, label]);
    const count = matches.length;
    collect({
      spaceId: space.id,
      pageId: page.id,
      title: label,
      path,
    });
    if (duplicate && count !== matches.length) repeated.push(page);
  }
  if (repeated.length) {
    const hints = cardHints(repeated, cards);
    for (const { result } of matches) result.hint = hints.get(result.pageId)?.[0];
  }
  for (const space of spaces) {
    const first = firstPages.get(space.id);
    if (first)
      collect({
        spaceId: space.id,
        pageId: first.id,
        title: space.name,
        path: [],
      });
  }
  for (const card of cards) {
    const page = pageById.get(card.pageId)?.page;
    const space = page && spaceById.get(page.spaceId);
    if (!page || !space) continue;
    collect(
      {
        spaceId: space.id,
        pageId: page.id,
        cardId: card.id,
        title: card.title,
        path: paths.get(page.id)!,
      },
      card,
    );
  }
  const activeSpace = pageById.get(activePageId)?.page.spaceId;
  const distance = (hit: SearchResult) =>
    hit.pageId === activePageId ? 0 : hit.spaceId === activeSpace ? 1 : 2;
  matches.sort(
    (a, b) => a.rank - b.rank || distance(a.result) - distance(b.result) ||
      (indexed?.get(a.result.cardId ?? "")?.order ?? cards.length) -
      (indexed?.get(b.result.cardId ?? "")?.order ?? cards.length),
  );
  return matches.map(({ result }) => result);
}

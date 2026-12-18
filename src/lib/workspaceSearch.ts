import type {
  CardRecord,
  DirectoryCardData,
  MediaCardData,
  NoteCardData,
  PageRecord,
  SpaceRecord,
  TableCardData,
} from "@/types/workspace";
import { mediaSearchText } from "./storage";
import { tableStatus } from "./tableStatus";

interface SearchLocation {
  spaceId: string;
  pageId: string;
  cardId?: string;
  mediaId?: string;
}

export interface SearchResult extends SearchLocation {
  title: string;
  path: string[];
  excerpt?: string;
}

export interface SearchJump extends SearchLocation {
  query: string;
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

function cardFields(card: CardRecord) {
  const cached = cachedFields.get(card.data);
  if (cached) return cached;
  const fields: ReturnType<typeof field>[] = [];
  switch (card.type) {
    case "note": {
      // An inert template decodes entities and preserves words split by inline marks.
      const template = document.createElement("template");
      template.innerHTML = (card.data as NoteCardData).html ?? "";
      template.content
        .querySelectorAll("p,br,h1,h2,h3,li,pre")
        .forEach((el) => el.after(" "));
      fields.push(field(template.content.textContent ?? ""));
      break;
    }
    case "table": {
      const { columns, rows } = card.data as TableCardData;
      for (const column of columns) fields.push(field(column.label));
      for (const row of rows) {
        for (const column of columns) {
          const value = row.cells[column.id] ?? "";
          fields.push(
            field(column.kind === "status" ? tableStatus(value) : value),
          );
        }
      }
      break;
    }
    case "directory":
      for (const entry of (card.data as DirectoryCardData).entries) {
        fields.push(
          field(entry.primary),
          field(entry.secondary ?? ""),
          field(entry.tag ?? ""),
        );
      }
      break;
    case "media":
      for (const item of (card.data as MediaCardData).items) {
        fields.push(field(item.name, item.id));
        const text = mediaSearchText(item);
        if (text) fields.push(field(text, item.id));
      }
      break;
  }
  cachedFields.set(card.data, fields);
  return fields;
}

export function searchWorkspace(
  spaces: SpaceRecord[],
  pages: PageRecord[],
  cards: CardRecord[],
  query: string,
  activePageId: string,
): SearchResult[] {
  const term = query.toLowerCase();
  if (!term) return [];

  const spaceById = new Map(spaces.map((space) => [space.id, space]));
  const pageById = new Map(pages.map((page) => [page.id, page]));
  const firstPages = new Map<string, PageRecord>();
  const matches: Array<{ result: SearchResult; rank: number }> = [];

  function collect(result: SearchResult, card?: CardRecord) {
    const title = result.title.toLowerCase();
    const index = title.indexOf(term);
    let rank = title === term ? 0 : index === 0 ? 1 : 2;
    if (index < 0) {
      const hit =
        card && cardFields(card).find((part) => part.lower.includes(term));
      if (!hit) return;
      const offset = hit.lower.indexOf(term);
      const boundary = hit.value.indexOf(" ", offset - 23);
      const start =
        offset < 24
          ? 0
          : boundary >= 0 && boundary < offset - 10
            ? boundary + 1
            : offset - 16;
      result.excerpt =
        (start ? "…" : "") + hit.value.slice(start, offset + term.length + 54);
      result.mediaId = hit.mediaId;
      rank = 3;
    }
    matches.push({ result, rank });
  }

  for (const page of pages) {
    const space = spaceById.get(page.spaceId);
    if (!space) continue;
    const first = firstPages.get(space.id);
    if (!first || first.orderIndex > page.orderIndex)
      firstPages.set(space.id, page);
    collect({
      spaceId: space.id,
      pageId: page.id,
      title: page.title,
      path: [space.name],
    });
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
    const page = pageById.get(card.pageId);
    const space = page && spaceById.get(page.spaceId);
    if (!page || !space) continue;
    collect(
      {
        spaceId: space.id,
        pageId: page.id,
        cardId: card.id,
        title: card.title,
        path: [space.name, page.title],
      },
      card,
    );
  }
  const activeSpace = pageById.get(activePageId)?.spaceId;
  const distance = (hit: SearchResult) =>
    hit.pageId === activePageId ? 0 : hit.spaceId === activeSpace ? 1 : 2;
  matches.sort(
    (a, b) => a.rank - b.rank || distance(a.result) - distance(b.result),
  );
  return matches.map(({ result }) => result);
}

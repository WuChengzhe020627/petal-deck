import type { CardRecord, PageRecord } from "@/types/workspace";
import { defaultCardTitle } from "@/data/cardDefaults";
import { en } from "@/i18n/en";
import { zhCN } from "@/i18n/zh-CN";

// Only decorate fresh display labels, never the saved names or the prompt.
// The suffix itself may already belong to another real page or folder.
export function numberDuplicates<T extends { label: string }>(choices: Map<string, T>, reserved: string[] = []) {
  const totals = new Map(reserved.map(label => [label, 1]));
  for (const { label } of choices.values()) {
    totals.set(label, (totals.get(label) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  for (const choice of choices.values()) {
    const { label } = choice;
    if (totals.get(label)! < 2) continue;
    let n = (seen.get(label) ?? 0) + 1;
    while (totals.has(label + " · " + n)) n++;
    seen.set(label, n);
    choice.label = label + " · " + n;
  }
  return choices;
}

interface PageLabel { page: PageRecord; label: string; duplicate: boolean }

// Pages are immutable snapshots. Reuse the same labels for the navigator,
// picker, search paths and citations, independent of the current filter.
const cache = new WeakMap<PageRecord[], { untitled: string; names: Map<string, PageLabel> }>();

export function pageLabels(pages: PageRecord[], locale: string) {
  const untitled = (locale === "zh-CN" ? zhCN : en).canvas.untitledPage;
  const previous = cache.get(pages);
  if (previous?.untitled === untitled) return previous.names;
  const spaces = new Map<string, Map<string, PageLabel>>();
  const names = new Map<string, PageLabel>();
  for (const page of [...pages].sort((a, b) => a.orderIndex - b.orderIndex)) {
    let group = spaces.get(page.spaceId);
    if (!group) spaces.set(page.spaceId, group = new Map());
    const entry = { page, label: page.title.trim() || untitled, duplicate: false };
    group.set(page.id, entry);
    names.set(page.id, entry);
  }
  for (const group of spaces.values()) numberDuplicates(group);
  for (const entry of names.values()) entry.duplicate = entry.label !== (entry.page.title.trim() || untitled);
  cache.set(pages, { untitled, names });
  return names;
}

export function shortTitle(value: string, max: number) {
  return [...value.trim().slice(0, max * 2)].slice(0, max).join("");
}

const hintLimit = 3;
const hintLength = 48;

export function cardHints(pages: { id: string }[], cards: CardRecord[]) {
  const allowed = new Set(pages.map(p => p.id));
  const titles = new Map<string, string[]>();
  if (!allowed.size) return titles;
  const defaults = new Map<string, string[]>();
  for (const card of cards) {
    const id = card.pageId;
    if (!allowed.has(id) || !card.showTitle || titles.get(id)?.length === hintLimit) continue;
    const title = shortTitle(card.title, hintLength);
    if (!title) continue;
    // A generic "Blank" page may start with three untouched card names.
    // Leave room for descriptive headings further down the canvas.
    const generic = title === defaultCardTitle(card.type, en) || title === defaultCardTitle(card.type, zhCN);
    const group = generic ? defaults : titles;
    const hints = group.get(id) ?? [];
    if (hints.length < hintLimit && !hints.includes(title)) hints.push(title);
    group.set(id, hints);
  }
  for (const [id, fallback] of defaults) {
    const combined = new Set([...(titles.get(id) ?? []), ...fallback]);
    titles.set(id, [...combined].slice(0, hintLimit));
  }
  return titles;
}

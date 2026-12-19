import { collides, type LayoutItem } from "react-grid-layout/core";
import { createDefaultCardPayload } from "@/data/seed";
import type { CardRecord, CardType, MediaCardData, NoteCardData, TableCardData } from "@/types/workspace";
import { columns } from "./bentoLayout";
import { cardTints, isHexColor } from "./color";
import { STATUS_VALUES } from "./tableStatus";

export interface Stage {
  status: "pending" | "applied" | "discarded";
  spaceId: string;
  pageId: string;
  changes: { before: CardRecord | null; after: CardRecord }[];
}

export const stagingInstructions = `Propose edits only when the user asks. Target the active page only.
Use up to 24 operations. Each operation is one of:
{"op":"create_card","type":"note","title":"Summary","data":{"text":"…"}}
{"op":"update_card","cardId":"an existing ID","title":"Revised title","data":{"append":"…"}}
For updates include only changed fields. Never repeat a cardId. No deletions, HTML or file paths.
For layout add "layout":{"x":0,"y":0,"w":6,"h":18} to each operation as needed.
Use whole grid cells, 12 columns, 20px rows, min 3x12 (flowchart 5x15). Omit layout for automatic placement.
Data formats (values are strings unless noted, URL fields use HTTP(S) or empty string):
note {text} for creation or {append} to add paragraphs to an existing note
metric {value,label,caption,citation}
bookmark {title,url,note}
timeline {events:[{id,date,title,detail}]}
accordion {entries:[{id,category,title,detail,source}]}
directory {entries:[{id,label,primary,secondary,tag}]}
table {columns:[{id,label,kind:"text"|"mono"|"status"}],rows:[{id,cells:{columnId:value}}]}
Only use "status" for these values: ${STATUS_VALUES.join(", ")}. Use "text" otherwise.
flowchart {nodes:[{id,x:number,y:number,label,tint:"rose"}],edges:[{id,source,target,label,bidirectional:boolean,dashed:boolean}]}
media {items:[]} for empty containers only. Never edit files.
Use unique IDs for list items. Send only changed items by existing id to patch them, or new IDs to append.
Flowchart source and target must reference node IDs. Table cell keys must be column IDs.`;

type Fields = Record<string, unknown>;
type Rule = (value: unknown, previous: unknown) => boolean;
type Rules = Record<string, Rule | Record<string, Rule>>;

function check(ok: unknown): asserts ok {
  if (!ok) throw new TypeError();
}

function object(value: unknown): value is Fields {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => same(v, b[i]));
  if (!object(a) || !object(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]));
}

export function changedData({ before, after }: Stage["changes"][number]) {
  return !before || !same(before.data, after.data);
}

const text = (v: unknown): v is string => typeof v === "string" && !v.includes("\0");
const optional = (v: unknown) => v === undefined || text(v);
const flag = (v: unknown) => typeof v === "boolean";
const id = (v: unknown): v is string =>
  text(v) && !!v.trim() && !(v in Object.prototype) && v !== "prototype";
const tint = (v: unknown) =>
  text(v) && (Object.hasOwn(cardTints, v) || isHexColor(v) || ["cream", "lilac", "sage"].includes(v));

function link(value: unknown, previous: unknown) {
  if (!text(value)) return false;
  if (value === "" || value === previous) return true;
  if (!/^https?:\/\//i.test(value) || /[\\\s\x00-\x1f]/.test(value)) return false;
  const url = new URL(value);
  return !!url.hostname && !url.username && !url.password;
}

// Match vault::valid_card. In addition, model edits can only extend notes with
// escaped paragraphs, never introduce markup, attach a file or remove a row.
const schemas: Record<CardType, Rules> = {
  note: {
    html: (v, previous) => {
      const prefix = text(previous) ? previous : "";
      return (
        text(v) &&
        v.startsWith(prefix) &&
        /^(?:<p>(?:[^<&]|&(?:amp|lt|gt);)*<\/p>)*$/.test(v.slice(prefix.length))
      );
    },
  },
  metric: { value: text, label: text, caption: text, citation: text },
  bookmark: { title: text, url: link, note: text },
  timeline: { events: { id, date: text, title: text, detail: text } },
  accordion: { entries: { id, category: text, title: text, detail: text, source: link } },
  directory: { entries: { id, label: optional, primary: text, secondary: optional, tag: optional } },
  table: {
    columns: { id, label: text, kind: (v) => v === "text" || v === "status" || v === "mono" },
    rows: {
      id,
      cells: (cells, old) =>
        object(cells) &&
        Object.values(cells).every(text) &&
        (!object(old) || Object.keys(old).every((k) => Object.hasOwn(cells, k))),
    },
  },
  flowchart: {
    nodes: { id, x: Number.isFinite, y: Number.isFinite, label: text, tint },
    edges: { id, source: id, target: id, label: text, bidirectional: flag, dashed: flag },
  },
  media: {
    items: (items, previous) => {
      if (!Array.isArray(items) || !same(items, previous ?? [])) return false;
      const seen = new Set<string>();
      for (const item of items) {
        if (
          !object(item) ||
          !id(item.id) ||
          seen.has(item.id) ||
          !text(item.name) ||
          !text(item.mimeType) ||
          !optional(item.assetId) ||
          !Number.isSafeInteger(item.sizeBytes) ||
          Number(item.sizeBytes) < 0 ||
          item.absPath !== undefined ||
          item.relPath !== undefined ||
          (item.previewUrl !== undefined &&
            (!/^media-sample-[12]$/.test(item.id) ||
              !text(item.previewUrl) ||
              !item.previewUrl.startsWith("data:image/svg+xml;charset=utf-8,")))
        )
          return false;
        seen.add(item.id);
      }
      return true;
    },
  },
};

function validateFields(fields: unknown, old: Fields, rules: Rules) {
  check(object(fields));
  // Preserve extension fields verbatim, including those nested in list items.
  for (const key of Object.keys(old)) check(Object.hasOwn(fields, key));
  for (const key of Object.keys(fields)) {
    if (!Object.hasOwn(rules, key)) check(same(fields[key], old[key]));
  }
  for (const [key, rule] of Object.entries(rules)) {
    const value = fields[key];
    const previous = old[key];
    if (typeof rule === "function") {
      check(rule(value, previous));
      continue;
    }
    const list = Array.isArray(previous) ? previous : [];
    check(Array.isArray(value) && value.length >= list.length);
    const seen = new Set<string>();
    value.forEach((item, index) => {
      check(object(item) && id(item.id) && !seen.has(item.id));
      seen.add(item.id);
      if (index < list.length) check(item.id === list[index].id);
      validateFields(item, list[index] ?? {}, rule);
    });
  }
}

function validType(value: unknown): value is CardType {
  return text(value) && Object.hasOwn(schemas, value);
}

function validateCard(card: unknown, pageId: string, original: unknown): asserts card is CardRecord {
  check(object(card) && id(card.id) && validType(card.type) && card.pageId === pageId);
  if (original === null) {
    const keys = [
      "id",
      "type",
      "title",
      "pageId",
      "showTitle",
      "tint",
      "data",
      "createdAt",
      "updatedAt",
      "x",
      "y",
      "w",
      "h",
    ];
    check(Object.keys(card).every((key) => keys.includes(key)) && card.showTitle === true);
  }
  check(
    text(card.title) &&
      flag(card.showTitle) &&
      tint(card.tint) &&
      Number.isSafeInteger(card.createdAt) &&
      Number.isSafeInteger(card.updatedAt),
  );
  const { x, y, w, h } = card;
  const diagram = card.type === "flowchart";
  const cell = (v: unknown): v is number => Number.isSafeInteger(v);
  check(
    cell(x) &&
      cell(y) &&
      cell(w) &&
      cell(h) &&
      x >= 0 &&
      x + w <= columns &&
      y >= 0 &&
      y <= 1_000_000 &&
      w >= (diagram ? 5 : 3) &&
      h >= (diagram ? 15 : 12) &&
      h <= 1000,
  );
  const previous = object(original) && object(original.data) ? original.data : {};
  validateFields(card.data, previous, schemas[card.type]);
  if (card.type === "flowchart") {
    const { nodes, edges } = card.data as { nodes: Fields[]; edges: Fields[] };
    const keys = new Set(nodes.map((n) => n.id));
    check(edges.every((e) => keys.has(e.source) && keys.has(e.target)));
  } else if (card.type === "table") {
    const data = card.data as TableCardData;
    const kinds = new Map(data.columns.map((c) => [c.id, c.kind]));
    const old = previous as Partial<TableCardData>;
    const oldKinds = new Map(old.columns?.map((c) => [c.id, c.kind]));
    const statuses = new Set<string>(STATUS_VALUES);
    // A small, sparse provider payload can otherwise expand into millions
    // of mounted table cells. Existing large tables may still be moved.
    check(kinds.size && (kinds.size * data.rows.length <= 4096 || same(previous, data)));
    data.rows.forEach((row, i) => {
      for (const [key, value] of Object.entries(row.cells)) {
        const previousValue = old.rows?.[i]?.cells[key];
        // Untouched legacy cells retain their original bytes. Reject new
        // status values the table would silently display as "Planned".
        if (value === previousValue && kinds.get(key) === oldKinds.get(key)) continue;
        check(kinds.has(key) && (kinds.get(key) !== "status" || statuses.has(value)));
      }
    });
  }
}

const rect = (c: CardRecord): LayoutItem => ({ i: c.id, x: c.x, y: c.y, w: c.w, h: c.h });

// Restored conversations are untrusted. Validate the full plan again, including
// its baseline, even when the provider never supplied the stored object directly.
export function validStage(input: unknown): input is Stage {
  try {
    check(object(input) && id(input.pageId) && id(input.spaceId));
    check(input.status === "pending" || input.status === "applied" || input.status === "discarded");
    check(Array.isArray(input.changes) && input.changes.length > 0 && input.changes.length <= 24);
    const placed: LayoutItem[] = [];
    for (const change of input.changes) {
      check(object(change));
      const { before, after } = change;
      if (before !== null) validateCard(before, input.pageId, before);
      validateCard(after, input.pageId, before);
      if (before) {
        check(!same({ ...before, updatedAt: after.updatedAt }, after));
        check(
          same(
            {
              ...before,
              title: after.title,
              data: after.data,
              updatedAt: after.updatedAt,
              x: after.x,
              y: after.y,
              w: after.w,
              h: after.h,
            },
            after,
          ),
        );
      }
      const target = rect(after);
      check(!placed.some((item) => item.i === target.i || collides(item, target)));
      placed.push(target);
    }
    return true;
  } catch {
    return false;
  }
}

function snapshot(card: CardRecord): CardRecord {
  if (card.type !== "media") return card;
  const items = (card.data as MediaCardData).items.map((item) => {
    const { absPath, relPath, previewUrl, ...metadata } = item;
    if (/^media-sample-[12]$/.test(item.id) && previewUrl?.startsWith("data:image/svg+xml;charset=utf-8,")) {
      return { ...metadata, previewUrl };
    }
    return metadata;
  });
  return { ...card, data: { ...card.data, items } };
}

export function stageMatches(stage: Stage, cards: CardRecord[]): boolean {
  if (stage.status !== "pending" || !validStage(stage)) return false;
  const current = new Map(cards.map((card) => [card.id, card]));
  const touched = new Set(stage.changes.map(({ after }) => after.id));
  const occupied = cards.filter((c) => c.pageId === stage.pageId && !touched.has(c.id)).map(rect);
  return stage.changes.every(({ before, after }) => {
    const live = current.get(after.id);
    if (before ? !live || !same(snapshot(live), before) : live) return false;
    const target = rect(after);
    return !occupied.some((item) => collides(item, target));
  });
}

export function mergeStage(stage: Stage, cards: CardRecord[]): CardRecord[] {
  const changed = new Map(stage.changes.map(({ after }) => [after.id, after]));
  const next = cards.map((card) => {
    const updated = changed.get(card.id);
    if (!updated) return card;
    return card.type === "media" ? { ...updated, data: card.data } : updated;
  });
  for (const { before, after } of stage.changes) if (!before) next.push(after);
  return next;
}

function patchData(type: CardType, before: CardRecord | null, patch: unknown): CardRecord["data"] {
  if (before && patch === undefined) return before.data;
  check(object(patch));
  if (type === "note") {
    const value = before ? patch.append : patch.text;
    check(text(value) && value.trim() && Object.keys(patch).length === 1);
    const escaped = value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    const html = (before?.data as NoteCardData | undefined)?.html ?? "";
    return { ...before?.data, html: html + "<p>" + escaped.replace(/\r\n?|\n/g, "</p><p>") + "</p>" };
  }
  const previous = before?.data as Fields | undefined;
  const data: Fields = { ...previous, ...patch };
  for (const [key, value] of Object.entries(patch)) {
    check(Object.hasOwn(schemas[type], key));
    if (!Array.isArray(value) || type === "media") continue;
    const original: Fields[] = (previous?.[key] as Fields[]) ?? [];
    const rows = new Map(original.map((item) => [item.id, item]));
    const seen = new Set<string>();
    for (const item of value as unknown[]) {
      check(object(item) && id(item.id) && !seen.has(item.id));
      seen.add(item.id);
      const old = rows.get(item.id);
      const next = { ...old, ...item };
      if (object(old?.cells) && object(item.cells)) next.cells = { ...old.cells, ...item.cells };
      rows.set(item.id, next);
    }
    data[key] = Array.from(rows.values());
  }
  return data as unknown as CardRecord["data"];
}

// Reserve all stationary rectangles first. Removing the moving set as a unit
// permits swaps, while later collisions only displace the proposed card.
function place(after: CardRecord, occupied: LayoutItem[], autoX: boolean) {
  let best: LayoutItem | undefined;
  for (let x = after.x; x <= (autoX ? columns - after.w : after.x); x++) {
    const item = { ...rect(after), x };
    for (const obstacle of occupied) {
      if (collides(item, obstacle)) item.y = obstacle.y + obstacle.h;
    }
    if (!best || item.y < best.y) best = item;
  }
  check(best);
  after.x = best.x;
  after.y = best.y;
  occupied.push(best);
  occupied.sort((a, b) => a.y - b.y);
}

export function makeStage(operations: unknown, spaceId: string, pageId: string, cards: CardRecord[]): Stage {
  check(Array.isArray(operations) && operations.length && operations.length <= 24);
  const page = cards.filter((c) => c.pageId === pageId);
  const bottom = page.reduce((y, c) => Math.max(y, c.y + c.h), 0);
  const moving = new Set<string>();
  const autoX = new Set<string>();
  const touched = new Set<string>();
  const stage: Stage = { status: "pending", spaceId, pageId, changes: [] };
  const now = Date.now();
  for (const op of operations as unknown[]) {
    check(object(op) && (op.op === "create_card" || op.op === "update_card"));
    const create = op.op === "create_card";
    const keys = ["op", create ? "type" : "cardId", "title", "layout", "data"];
    check(Object.keys(op).every((key) => keys.includes(key)));
    const layout = op.layout === undefined ? {} : op.layout;
    check(object(layout) && Object.keys(layout).every((key) => ["x", "y", "w", "h"].includes(key)));
    let before: CardRecord | null = null;
    let base: CardRecord;
    if (create) {
      check(validType(op.type) && text(op.title));
      base = {
        ...createDefaultCardPayload(op.type),
        type: op.type,
        pageId,
        id: crypto.randomUUID(),
        x: 0,
        y: bottom,
        showTitle: true,
        title: op.title,
        createdAt: now,
        updatedAt: now,
      };
      if (layout.x === undefined) autoX.add(base.id);
    } else {
      const card = page.find((c) => c.id === op.cardId);
      check(card && !touched.has(card.id));
      touched.add(card.id);
      before = snapshot(card);
      base = before;
    }
    const after = { ...base, ...layout, updatedAt: now, data: patchData(base.type, before, op.data) };
    if (op.title !== undefined) {
      check(text(op.title));
      after.title = op.title;
    }
    validateCard(after, pageId, before);
    if (!before || !same(rect(after), rect(before))) moving.add(after.id);
    // Never share mutable nested values between a preview and its baseline.
    stage.changes.push({ before: structuredClone(before), after });
  }
  const occupied = page
    .filter((c) => !moving.has(c.id))
    .map(rect)
    .sort((a, b) => a.y - b.y);
  for (const { after } of stage.changes) {
    if (moving.has(after.id)) place(after, occupied, autoX.has(after.id));
  }
  stage.changes = stage.changes.filter(
    ({ before, after }) => !before || !same({ ...before, updatedAt: after.updatedAt }, after),
  );
  check(stageMatches(stage, cards));
  return stage;
}

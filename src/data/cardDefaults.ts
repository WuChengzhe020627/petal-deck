import { en, type TranslationDict } from "@/i18n/en";
import type { CardRecord, CardTint, CardType } from "@/types/workspace";

export function defaultCardTitle(type: CardType, labels: TranslationDict) {
  if (type === "note") return labels.defaults.newNote;
  if (type === "table") return labels.defaults.matrix;
  if (type === "directory") return labels.cardTypes.directoryShort;
  return labels.cardTypes[type];
}

export function createDefaultCardPayload(type: CardType, labels: TranslationDict = en): {
  title: string;
  w: number;
  h: number;
  tint: CardTint;
  data: CardRecord["data"];
} {
  const base = { title: defaultCardTitle(type, labels), tint: "white" as const };
  switch (type) {
    case "note":
      return {
        ...base,
        w: 6,
        h: 21,
        data: {
          html: "<p></p>",
        },
      };
    case "table": {
      const c1 = `col-${crypto.randomUUID().slice(0, 6)}`;
      const c2 = `col-${crypto.randomUUID().slice(0, 6)}`;
      const c3 = `col-${crypto.randomUUID().slice(0, 6)}`;
      return {
        ...base,
        w: 7,
        h: 21,
        data: {
          columns: [
            { id: c1, label: labels.defaults.item, kind: "text" },
            { id: c2, label: labels.defaults.status, kind: "status" },
            { id: c3, label: labels.defaults.notes, kind: "text" },
          ],
          rows: [
            {
              id: `row-${crypto.randomUUID().slice(0, 6)}`,
              cells: { [c1]: labels.defaults.first, [c2]: "Active", [c3]: "" },
            },
            {
              id: `row-${crypto.randomUUID().slice(0, 6)}`,
              cells: { [c1]: labels.defaults.second, [c2]: "Planned", [c3]: "" },
            },
          ],
        },
      };
    }
    case "flowchart": {
      const source = crypto.randomUUID();
      const target = crypto.randomUUID();
      return {
        ...base, w: 8, h: 21,
        data: {
          nodes: [
            { id: source, x: 0, y: 0, label: labels.defaults.start, tint: "rose" },
            { id: target, x: 240, y: 0, label: labels.defaults.finish, tint: "peony" },
          ],
          edges: [{ id: crypto.randomUUID(), source, target, label: "", dashed: false, bidirectional: false }],
        },
      };
    }
    case "timeline":
      return {
        ...base, w: 5, h: 18,
        data: { events: [{ id: crypto.randomUUID(), date: "", title: "", detail: "" }] },
      };
    case "accordion":
      return {
        ...base, w: 6, h: 18,
        data: { entries: [{ id: crypto.randomUUID(), category: "", title: "", detail: "", source: "" }] },
      };
    case "metric":
      return {
        ...base, w: 4, h: 15,
        data: { value: "", label: "", caption: "", citation: "" },
      };
    case "bookmark":
      return {
        ...base, w: 5, h: 15,
        data: { url: "", title: "", note: "" },
      };
    case "media":
      return {
        ...base,
        w: 5,
        h: 21,
        data: {
          items: [],
        },
      };
    case "directory":
      return {
        ...base,
        w: 5,
        h: 21,
        data: {
          entries: [
            {
              id: `dir-${crypto.randomUUID().slice(0, 6)}`,
              label: labels.defaults.primary,
              primary: labels.defaults.owner,
              secondary: labels.defaults.email,
              tag: labels.defaults.lead,
            },
          ],
        },
      };
  }
}

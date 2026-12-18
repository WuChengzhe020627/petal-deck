import type {
  CardRecord,
  CardTint,
  CardType,
  DirectoryCardData,
  MediaCardData,
  NoteCardData,
  PageRecord,
  PageTemplateId,
  SpaceRecord,
  TableCardData,
} from "@/types/workspace";

import { en } from "@/i18n/en";
import firstBloom from "./first-bloom.svg?raw";
import firstPhrase from "./first-phrase.svg?raw";

function sampleImage(id: string, name: string, svg: string) {
  return {
    id,
    name,
    mimeType: "image/svg+xml",
    sizeBytes: new TextEncoder().encode(svg).length,
    previewUrl: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg),
  };
}

export const sampleArtwork = [
  sampleImage("media-sample-1", en.sample.bloom, firstBloom),
  sampleImage("media-sample-2", en.sample.phrase, firstPhrase),
];

export function createSampleWorkspaceSeed(): {
  spaces: SpaceRecord[];
  pages: PageRecord[];
  cards: CardRecord[];
} {
  const now = Date.now();
  const spaceId = "space-getting-started";
  const overviewPageId = "page-gs-overview";
  const tokensPageId = "page-gs-tokens";

  const spaces: SpaceRecord[] = [
    {
      id: spaceId,
      name: "Getting Started",
      icon: "sparkles",
      accent: "rose",
      orderIndex: 0,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const pages: PageRecord[] = [
    {
      id: overviewPageId,
      spaceId,
      title: "Overview",
      icon: "layout-grid",
      orderIndex: 0,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: tokensPageId,
      spaceId,
      title: "Design Tokens",
      icon: "palette",
      orderIndex: 1,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const cards: CardRecord[] = [
    {
      id: "card-gs-brief",
      pageId: overviewPageId,
      type: "note",
      title: "Workspace Brief",
      showTitle: true,
      x: 0,
      y: 0,
      w: 7,
      h: 7,
      tint: "white",
      data: {
        html: [
          `<h2>${en.sample.heading}</h2>`,
          `<p>${en.sample.intro}</p>`,
          '<ul data-type="taskList">',
          `<li data-type="taskItem" data-checked="true"><label><input type="checkbox" checked></label><div><p>${en.sample.open}</p></div></li>`,
          `<li data-type="taskItem" data-checked="false"><label><input type="checkbox"></label><div><p>${en.sample.edit}</p></div></li>`,
          `<li data-type="taskItem" data-checked="false"><label><input type="checkbox"></label><div><p>${en.sample.drop}</p></div></li>`,
          "</ul>",
          `<div data-type="callout" class="petal-callout"><p>${en.sample.callout}</p></div>`,
        ].join(""),
      } satisfies NoteCardData,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "card-gs-roster",
      pageId: overviewPageId,
      type: "directory",
      title: "Core Architecture",
      showTitle: true,
      x: 7,
      y: 0,
      w: 5,
      h: 7,
      tint: "white",
      data: {
        entries: [
          {
            id: "dir-1",
            label: "Desktop app",
            primary: "Desktop app",
            secondary: "macOS Overlay and Windows Tray",
            tag: "Tauri v2",
          },
          {
            id: "dir-2",
            label: "Local search",
            primary: "Local search",
            secondary: "Offline full-text indexing",
            tag: "SQLite + FTS5",
          },
          {
            id: "dir-3",
            label: "Page grid",
            primary: "Page grid",
            secondary: "Free 2D placement across columns",
            tag: "12 columns",
          },
          {
            id: "dir-4",
            label: "Card geometry",
            primary: "Card geometry",
            secondary: "Concentric radius and spacing",
            tag: "14 / 16 px",
          },
        ],
      } satisfies DirectoryCardData,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "card-gs-matrix",
      pageId: overviewPageId,
      type: "table",
      title: "System Comparison",
      showTitle: true,
      x: 0,
      y: 7,
      w: 7,
      h: 6,
      tint: "white",
      data: {
        columns: [
          { id: "col-module", label: "Module", kind: "text" },
          { id: "col-status", label: "Status", kind: "status" },
          { id: "col-surface", label: "Engine", kind: "mono" },
          { id: "col-notes", label: "Role", kind: "text" },
        ],
        rows: [
          {
            id: "row-1",
            cells: {
              "col-module": "Rich notes",
              "col-status": "Active",
              "col-surface": "TipTap v3",
              "col-notes": "Markdown, checklists",
            },
          },
          {
            id: "row-2",
            cells: {
              "col-module": "Tables",
              "col-status": "Active",
              "col-surface": "TSV / Grid",
              "col-notes": "Edit cells, paste rows",
            },
          },
          {
            id: "row-3",
            cells: {
              "col-module": "Media vault",
              "col-status": "Ready",
              "col-surface": "Lightbox",
              "col-notes": "Preview images, files",
            },
          },
          {
            id: "row-4",
            cells: {
              "col-module": "Lumen RAG",
              "col-status": "Planned",
              "col-surface": "OpenRouter",
              "col-notes": "Semantic card retrieval",
            },
          },
        ],
      } satisfies TableCardData,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "card-gs-vault",
      pageId: overviewPageId,
      type: "media",
      title: "Reference Vault",
      showTitle: true,
      x: 7,
      y: 7,
      w: 5,
      h: 6,
      tint: "white",
      data: {
        items: [
          ...sampleArtwork.map((image) => ({ ...image, createdAt: now })),
          {
            id: "media-sample-3",
            name: "architecture-notes.md",
            mimeType: "text/markdown",
            sizeBytes: 4280,
            createdAt: now,
          },
        ],
      } satisfies MediaCardData,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "card-tokens-note",
      pageId: tokensPageId,
      type: "note",
      title: "Sakura Porcelain Spec",
      showTitle: true,
      x: 0,
      y: 0,
      w: 5,
      h: 7,
      tint: "rose",
      data: {
        html: `<h3>${en.sample.frame}</h3><p>${en.sample.corners}</p><p>${en.sample.tint}</p>`,
      } satisfies NoteCardData,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "card-tokens-table",
      pageId: tokensPageId,
      type: "table",
      title: "Palette Tokens",
      showTitle: true,
      x: 5,
      y: 0,
      w: 7,
      h: 7,
      tint: "white",
      data: {
        columns: [
          { id: "col-token", label: "Token", kind: "mono" },
          { id: "col-hex", label: "Value", kind: "mono" },
          { id: "col-role", label: "Role", kind: "text" },
        ],
        rows: [
          {
            id: "tok-1",
            cells: {
              "col-token": "--shell-bg",
              "col-hex": "#FFF5F7",
              "col-role": "Seamless Sakura frame",
            },
          },
          {
            id: "tok-2",
            cells: {
              "col-token": "--card-bg",
              "col-hex": "#FFFFFF",
              "col-role": "Card surface",
            },
          },
          {
            id: "tok-3",
            cells: {
              "col-token": "--accent",
              "col-hex": "#C2436B",
              "col-role": "Primary controls and focus rings",
            },
          },
          {
            id: "tok-4",
            cells: {
              "col-token": "--ink-primary",
              "col-hex": "#30242D",
              "col-role": "Primary text",
            },
          },
        ],
      } satisfies TableCardData,
      createdAt: now,
      updatedAt: now,
    },
  ];

  return { spaces, pages, cards };
}

export function createDefaultCardPayload(type: CardType): {
  title: string;
  w: number;
  h: number;
  tint: CardTint;
  data: NoteCardData | TableCardData | MediaCardData | DirectoryCardData;
} {
  switch (type) {
    case "note":
      return {
        title: "New Note",
        w: 6,
        h: 7,
        tint: "white",
        data: {
          html: "<p></p>",
        },
      };
    case "table": {
      const c1 = `col-${crypto.randomUUID().slice(0, 6)}`;
      const c2 = `col-${crypto.randomUUID().slice(0, 6)}`;
      const c3 = `col-${crypto.randomUUID().slice(0, 6)}`;
      return {
        title: "Comparison Matrix",
        w: 7,
        h: 7,
        tint: "white",
        data: {
          columns: [
            { id: c1, label: "Item", kind: "text" },
            { id: c2, label: "Status", kind: "status" },
            { id: c3, label: "Notes", kind: "text" },
          ],
          rows: [
            {
              id: `row-${crypto.randomUUID().slice(0, 6)}`,
              cells: { [c1]: "Entry A", [c2]: "Active", [c3]: "" },
            },
            {
              id: `row-${crypto.randomUUID().slice(0, 6)}`,
              cells: { [c1]: "Entry B", [c2]: "Planned", [c3]: "" },
            },
          ],
        },
      };
    }
    case "media":
      return {
        title: "Media & Files",
        w: 5,
        h: 7,
        tint: "cream",
        data: {
          items: [],
        },
      };
    case "directory":
      return {
        title: "Directory",
        w: 5,
        h: 7,
        tint: "rose",
        data: {
          entries: [
            {
              id: `dir-${crypto.randomUUID().slice(0, 6)}`,
              label: "Primary Contact",
              primary: "Owner Name",
              secondary: "team@domain.org",
              tag: "LEAD",
            },
          ],
        },
      };
  }
}

export function buildCardsFromTemplate(
  pageId: string,
  templateId: PageTemplateId,
): CardRecord[] {
  const now = Date.now();
  if (templateId === "blank") return [];

  if (templateId === "architecture") {
    const table = createDefaultCardPayload("table");
    const media = createDefaultCardPayload("media");
    return [
      {
        id: crypto.randomUUID(),
        pageId,
        type: "note",
        title: "Architecture Summary",
        showTitle: true,
        x: 0,
        y: 0,
        w: 6,
        h: 7,
        tint: "white",
        data: {
          html: "<h3>System Scope</h3><p>Capture key components, invariants, and trade-offs.</p>",
        },
        createdAt: now,
        updatedAt: now,
      },
      {
        id: crypto.randomUUID(),
        pageId,
        type: "media",
        title: "Diagrams & Specs",
        showTitle: true,
        x: 6,
        y: 0,
        w: 6,
        h: 7,
        tint: media.tint,
        data: media.data,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: crypto.randomUUID(),
        pageId,
        type: "table",
        title: "Component Matrix",
        showTitle: true,
        x: 0,
        y: 7,
        w: 12,
        h: 7,
        tint: table.tint,
        data: table.data,
        createdAt: now,
        updatedAt: now,
      },
    ];
  }

  if (templateId === "comparison") {
    const table = createDefaultCardPayload("table");
    return [
      {
        id: crypto.randomUUID(),
        pageId,
        type: "note",
        title: "Evaluation Criteria",
        showTitle: true,
        x: 0,
        y: 0,
        w: 4,
        h: 8,
        tint: "rose",
        data: {
          html: "<p>Define scoring baselines and constraints before comparing options.</p>",
        },
        createdAt: now,
        updatedAt: now,
      },
      {
        id: crypto.randomUUID(),
        pageId,
        type: "table",
        title: "Comparison Sheet",
        showTitle: true,
        x: 4,
        y: 0,
        w: 8,
        h: 8,
        tint: "white",
        data: table.data,
        createdAt: now,
        updatedAt: now,
      },
    ];
  }

  // research
  const media = createDefaultCardPayload("media");
  const directory = createDefaultCardPayload("directory");
  return [
    {
      id: crypto.randomUUID(),
      pageId,
      type: "media",
      title: "Source Vault",
      showTitle: true,
      x: 0,
      y: 0,
      w: 7,
      h: 8,
      tint: "cream",
      data: media.data,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: crypto.randomUUID(),
      pageId,
      type: "directory",
      title: "Key References",
      showTitle: true,
      x: 7,
      y: 0,
      w: 5,
      h: 8,
      tint: directory.tint,
      data: directory.data,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

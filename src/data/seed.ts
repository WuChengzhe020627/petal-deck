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

const SVG_CARD_PALETTE =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" width="640" height="420">
  <defs>
    <linearGradient id="g1" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#FFF5F7"/>
      <stop offset="100%" stop-color="#F8D8E2"/>
    </linearGradient>
  </defs>
  <rect width="640" height="420" rx="28" fill="url(#g1)"/>
  <rect x="34" y="34" width="572" height="352" rx="22" fill="#FFFFFF" stroke="#F0DFE3" stroke-width="2"/>
  <rect x="64" y="68" width="148" height="120" rx="16" fill="#FBF1F3" stroke="#EFE3E6"/>
  <rect x="232" y="68" width="148" height="120" rx="16" fill="#FCE8EE"/>
  <rect x="400" y="68" width="176" height="120" rx="16" fill="#D96B88"/>
  <rect x="64" y="210" width="246" height="140" rx="16" fill="#FFFBF5" stroke="#EFE3E6"/>
  <rect x="330" y="210" width="246" height="140" rx="16" fill="#F8F6FC" stroke="#EFE3E6"/>
  <circle cx="96" cy="98" r="8" fill="#D96B88"/>
  <rect x="114" y="93" width="68" height="10" rx="5" fill="#2D2226" opacity="0.16"/>
  <rect x="430" y="108" width="116" height="14" rx="7" fill="#FFFFFF" opacity="0.88"/>
  <rect x="430" y="132" width="84" height="10" rx="5" fill="#FFFFFF" opacity="0.55"/>
</svg>`);

const SVG_CONCENTRIC_GEOMETRY =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" width="640" height="420">
  <rect width="640" height="420" rx="28" fill="#FBF1F3"/>
  <rect x="32" y="32" width="576" height="356" rx="26" fill="#FFFFFF" stroke="#F0DFE3" stroke-width="2"/>
  <rect x="56" y="56" width="528" height="308" rx="18" fill="#FFF7F9" stroke="#EFE3E6" stroke-width="2"/>
  <rect x="84" y="84" width="220" height="252" rx="12" fill="#FFFFFF" stroke="#EFE3E6" stroke-width="2"/>
  <rect x="324" y="84" width="232" height="118" rx="12" fill="#FFFFFF" stroke="#EFE3E6" stroke-width="2"/>
  <rect x="324" y="218" width="232" height="118" rx="12" fill="#F5FAF7" stroke="#EFE3E6" stroke-width="2"/>
  <text x="110" y="128" font-family="system-ui, sans-serif" font-size="14" font-weight="600" fill="#2D2226">R_outer = R_inner + gap</text>
  <rect x="110" y="148" width="160" height="8" rx="4" fill="#FCE8EE"/>
  <rect x="110" y="168" width="128" height="8" rx="4" fill="#EFE3E6"/>
  <circle cx="352" cy="116" r="10" fill="#D96B88"/>
  <rect x="374" y="110" width="110" height="12" rx="6" fill="#2D2226" opacity="0.14"/>
</svg>`);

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
      w: 6,
      h: 8,
      tint: "white",
      data: {
        html: [
          "<h2>Modular Bento Knowledge</h2>",
          "<p>Every page arranges <strong>atomic cards</strong> on a 12-column grid inside concentric floating islands. Click anywhere to edit directly, or toggle <code>Arrange</code> in the topbar to drag and resize.</p>",
          '<ul data-type="taskList">',
          '<li data-type="taskItem" data-checked="true"><label><input type="checkbox" checked></label><div><p>Sakura Porcelain shell with concentric floating islands</p></div></li>',
          '<li data-type="taskItem" data-checked="false"><label><input type="checkbox"></label><div><p>Type <code>/</code> on a new line to insert headings, lists, or callouts</p></div></li>',
          '<li data-type="taskItem" data-checked="false"><label><input type="checkbox"></label><div><p>Use <code>Arrange</code> mode to reorder cards or change surface tints</p></div></li>',
          "</ul>",
          '<div data-type="callout" class="petal-callout"><p><strong>Tip:</strong> All spaces, pages, and cards save locally inside your native app data directory.</p></div>',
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
      x: 6,
      y: 0,
      w: 6,
      h: 8,
      tint: "rose",
      data: {
        entries: [
          {
            id: "dir-1",
            label: "Desktop Runtime",
            primary: "Tauri v2 Overlay Shell",
            secondary: "Native macOS traffic lights + Windows controls",
            tag: "RUST",
          },
          {
            id: "dir-2",
            label: "Local Storage",
            primary: "SQLite + FTS5 Engine",
            secondary: "Zero external database dependencies",
            tag: "petal.db",
          },
          {
            id: "dir-3",
            label: "Canvas Grid",
            primary: "12-Column Bento Layout",
            secondary: "Separate Read/Edit and Arrange modes",
            tag: "12-COL",
          },
          {
            id: "dir-4",
            label: "Concentric Radius",
            primary: "18px Island / 12px Card / 8px Gap",
            secondary: "R_outer = R_inner + gap alignment",
            tag: "APPLE-R",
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
      y: 8,
      w: 7,
      h: 8,
      tint: "white",
      data: {
        columns: [
          { id: "col-module", label: "Module", kind: "text" },
          { id: "col-status", label: "Status", kind: "status" },
          { id: "col-surface", label: "Surface", kind: "mono" },
          { id: "col-notes", label: "Capability", kind: "text" },
        ],
        rows: [
          {
            id: "row-1",
            cells: {
              "col-module": "Rich Note",
              "col-status": "Active",
              "col-surface": "TipTap v3",
              "col-notes": "Markdown, checklists, slash menu",
            },
          },
          {
            id: "row-2",
            cells: {
              "col-module": "Matrix Table",
              "col-status": "Active",
              "col-surface": "TSV / Grid",
              "col-notes": "Inline cells, status chips, Excel paste",
            },
          },
          {
            id: "row-3",
            cells: {
              "col-module": "Media Vault",
              "col-status": "Ready",
              "col-surface": "Lightbox",
              "col-notes": "Drag-drop images and local documents",
            },
          },
          {
            id: "row-4",
            cells: {
              "col-module": "Copilot RAG",
              "col-status": "Planned",
              "col-surface": "OpenRouter",
              "col-notes": "Hybrid FTS5 + vector retrieval (M3)",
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
      y: 8,
      w: 5,
      h: 8,
      tint: "cream",
      data: {
        items: [
          {
            id: "media-sample-1",
            name: "Sakura-Palette-Board.svg",
            mimeType: "image/svg+xml",
            sizeBytes: 1840,
            previewUrl: SVG_CARD_PALETTE,
            createdAt: now,
          },
          {
            id: "media-sample-2",
            name: "Concentric-Geometry.svg",
            mimeType: "image/svg+xml",
            sizeBytes: 1420,
            previewUrl: SVG_CONCENTRIC_GEOMETRY,
            createdAt: now,
          },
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
        html: "<h3>Seamless Frame</h3><p>The topbar and left sidebar share a single continuous <code>#FBF1F3</code> background with zero hairline seams, framing the floating <code>18px</code> white islands.</p><p>Hover any card to adjust its surface tint or toggle its header.</p>",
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
              "col-hex": "#FBF1F3",
              "col-role": "Seamless Sakura frame",
            },
          },
          {
            id: "tok-2",
            cells: {
              "col-token": "--island-bg",
              "col-hex": "#FFFFFF",
              "col-role": "Floating canvas and AI islands",
            },
          },
          {
            id: "tok-3",
            cells: {
              "col-token": "--accent",
              "col-hex": "#D96B88",
              "col-role": "Primary controls and focus rings",
            },
          },
          {
            id: "tok-4",
            cells: {
              "col-token": "--ink-primary",
              "col-hex": "#2D2226",
              "col-role": "Warm cocoa charcoal typography",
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

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { CloseBehaviorModal } from "@/components/CloseBehaviorModal";
import { LumenPanel } from "@/components/LumenPanel";
import { MainCanvas } from "@/components/MainCanvas";
import { SettingsModal } from "@/components/SettingsModal";
import { Sidebar } from "@/components/Sidebar";
import { SplashOverlay } from "@/components/SplashOverlay";
import { Topbar } from "@/components/Topbar";
import { LightboxModal } from "@/components/cards/LightboxModal";
import { PetalContextMenu } from "@/components/ui/PetalContextMenu";
import { usePetalScrollbars } from "@/hooks/usePetalScrollbars";
import {
  buildCardsFromTemplate,
  createDefaultCardPayload,
  createSampleWorkspaceSeed,
} from "@/data/seed";
import { searchWorkspace, type SearchJump } from "@/lib/workspaceSearch";
import { I18nProvider } from "@/i18n";
import { detectHostPlatform, isTauriRuntime } from "@/lib/platform";
import {
  DEFAULT_APP_CONFIG,
  deleteCard,
  deletePage,
  deleteSpace,
  hideToTray,
  loadWorkspace,
  quitApp,
  reorderPages,
  saveConfig,
  seedWorkspace,
  updateCardsLayout,
  upsertCard,
  upsertPage,
  upsertSpace,
} from "@/lib/storage";
import type {
  AppConfig,
  CardLayoutPatch,
  CardRecord,
  CardType,
  MediaItem,
  PageRecord,
  PageTemplateId,
  SpaceAccent,
  SpaceRecord,
} from "@/types/workspace";

export function App() {
  const hostPlatform = useMemo(() => detectHostPlatform(), []);
  usePetalScrollbars();

  const [spaces, setSpaces] = useState<SpaceRecord[]>([]);
  const [pages, setPages] = useState<PageRecord[]>([]);
  const [cards, setCards] = useState<CardRecord[]>([]);
  const [config, setConfig] = useState<AppConfig>(DEFAULT_APP_CONFIG);
  const [dataDir, setDataDir] = useState<string>("");
  const [ready, setReady] = useState(false);

  const [activeSpaceId, setActiveSpaceId] = useState<string>("");
  const [activePageId, setActivePageId] = useState<string>("");
  const [editMode, setEditMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchJump, setSearchJump] = useState<SearchJump | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [closeModalOpen, setCloseModalOpen] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);

  const [lightboxState, setLightboxState] = useState<{
    items: MediaItem[];
    index: number | null;
  }>({ items: [], index: null });

  const searchInputRef = useRef<HTMLInputElement>(null);
  const cardSaveTimers = useRef<Record<string, number>>({});
  const pageSaveTimers = useRef<Record<string, number>>({});
  const configSaveTimer = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    async function bootstrap() {
      const snap = await loadWorkspace();
      if (!active) return;

      let loadedSpaces = snap.spaces;
      let loadedPages = snap.pages;
      let loadedCards = snap.cards;

      if (loadedSpaces.length === 0) {
        const seed = createSampleWorkspaceSeed();
        await seedWorkspace(seed.spaces, seed.pages, seed.cards);
        loadedSpaces = seed.spaces;
        loadedPages = seed.pages;
        loadedCards = seed.cards;
      }

      const firstSpaceId = loadedSpaces[0]?.id ?? "";
      const firstPageId =
        loadedPages.find((p) => p.spaceId === firstSpaceId)?.id ?? "";

      setSpaces(loadedSpaces);
      setPages(loadedPages);
      setCards(loadedCards);
      setConfig({ ...snap.config, aiPanelCollapsed: true });
      setDataDir(snap.dataDir);
      setActiveSpaceId(firstSpaceId);
      setActivePageId(firstPageId);
      setReady(true);
    }

    void bootstrap();
    return () => {
      active = false;
    };
  }, []);

  // Listen for close confirmation requests from Tauri backend
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;
    void listen("petal:close-requested", () => {
      setCloseModalOpen(true);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, []);

  const persistConfigDebounced = useCallback((nextConfig: AppConfig) => {
    if (configSaveTimer.current !== null) {
      window.clearTimeout(configSaveTimer.current);
    }
    configSaveTimer.current = window.setTimeout(() => {
      void saveConfig(nextConfig);
    }, 220);
  }, []);

  const updateConfig = useCallback(
    (next: AppConfig) => {
      setConfig(next);
      persistConfigDebounced(next);
    },
    [persistConfigDebounced],
  );

  const dialogOpen = settingsOpen || closeModalOpen || lightboxState.index !== null;

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      const mod = hostPlatform === "macos" ? e.metaKey : e.ctrlKey;
      if (dialogOpen) {
        if (mod && ["f", "[", "]"].includes(e.key.toLowerCase())) e.preventDefault();
        return;
      }
      if (mod && e.key === "[") {
        e.preventDefault();
        setConfig((prev) => {
          const next = { ...prev, sidebarCollapsed: !prev.sidebarCollapsed };
          persistConfigDebounced(next);
          return next;
        });
      } else if (mod && e.key === "]") {
        e.preventDefault();
        setConfig((prev) => {
          const next = { ...prev, aiPanelCollapsed: !prev.aiPanelCollapsed };
          persistConfigDebounced(next);
          return next;
        });
      } else if (mod && e.key.toLowerCase() === "f") {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dialogOpen, hostPlatform, persistConfigDebounced]);

  const spacePages = useMemo(
    () =>
      pages
        .filter((p) => p.spaceId === activeSpaceId)
        .sort((a, b) => a.orderIndex - b.orderIndex),
    [pages, activeSpaceId],
  );

  const activePage = useMemo(
    () => spacePages.find((p) => p.id === activePageId) ?? spacePages[0],
    [spacePages, activePageId],
  );

  const pageCards = useMemo(
    () => (activePage ? cards.filter((c) => c.pageId === activePage.id) : []),
    [cards, activePage],
  );

  const term = searchQuery.trim().replace(/\s+/g, " ");
  const results = useMemo(
    () => searchWorkspace(spaces, pages, cards, term, activePageId),
    [spaces, pages, cards, term, activePageId],
  );
  const matchedCardIds = useMemo(
    () => new Set(results.flatMap((hit) => hit.cardId ? [hit.cardId] : [])),
    [results],
  );

  const changeSearch = (value: string) => {
    setSearchQuery(value);
    setSearchJump(null);
  };

  // A debounced rename or edit must never upsert an item after deletion.
  const cancelPageSaves = (pageIds: Set<string>) => {
    for (const id of pageIds) {
      window.clearTimeout(pageSaveTimers.current[id]);
      delete pageSaveTimers.current[id];
    }
    for (const card of cards) {
      if (pageIds.has(card.pageId)) {
        window.clearTimeout(cardSaveTimers.current[card.id]);
        delete cardSaveTimers.current[card.id];
      }
    }
  };

  // Space handlers
  const handleSelectSpace = (spaceId: string) => {
    setActiveSpaceId(spaceId);
    const firstPage = pages
      .filter((p) => p.spaceId === spaceId)
      .sort((a, b) => a.orderIndex - b.orderIndex)[0];
    setActivePageId(firstPage?.id ?? "");
    changeSearch("");
  };

  const handleCreateSpace = async (
    name: string,
    icon: string,
    accent: SpaceAccent,
  ) => {
    const now = Date.now();
    const space: SpaceRecord = {
      id: crypto.randomUUID(),
      name,
      icon,
      accent,
      orderIndex: spaces.length,
      createdAt: now,
      updatedAt: now,
    };
    const defaultPage: PageRecord = {
      id: crypto.randomUUID(),
      spaceId: space.id,
      title: "Overview",
      icon: "layout-grid",
      orderIndex: 0,
      createdAt: now,
      updatedAt: now,
    };

    setSpaces((prev) => [...prev, space]);
    setPages((prev) => [...prev, defaultPage]);
    setActiveSpaceId(space.id);
    setActivePageId(defaultPage.id);

    await upsertSpace(space);
    await upsertPage(defaultPage);
  };

  const handleUpdateSpace = async (spaceId: string, patch: Partial<Pick<SpaceRecord, "name" | "accent">>) => {
    const target = spaces.find((s) => s.id === spaceId);
    if (!target) return;
    const updated: SpaceRecord = { ...target, ...patch, updatedAt: Date.now() };
    setSpaces((prev) => prev.map((s) => (s.id === spaceId ? updated : s)));
    await upsertSpace(updated);
  };

  const handleDeleteSpace = async (spaceId: string) => {
    if (spaces.length <= 1) return;
    const remainingSpaces = spaces.filter((s) => s.id !== spaceId);
    const removedPageIds = new Set(
      pages.filter((p) => p.spaceId === spaceId).map((p) => p.id),
    );
    const remainingPages = pages.filter((p) => p.spaceId !== spaceId);

    cancelPageSaves(removedPageIds);
    setSpaces(remainingSpaces);
    setPages(remainingPages);
    setCards((prev) => prev.filter((c) => !removedPageIds.has(c.pageId)));

    if (activeSpaceId === spaceId) {
      const nextSpace = remainingSpaces[0];
      setActiveSpaceId(nextSpace?.id ?? "");
      const nextPage = remainingPages.find((p) => p.spaceId === nextSpace?.id);
      setActivePageId(nextPage?.id ?? "");
    }

    await deleteSpace(spaceId);
  };

  // Page handlers
  const handleCreatePage = async (title: string, templateId: PageTemplateId) => {
    if (!activeSpaceId) return;
    const now = Date.now();
    const page: PageRecord = {
      id: crypto.randomUUID(),
      spaceId: activeSpaceId,
      title,
      icon: "file-text",
      orderIndex: spacePages.length,
      createdAt: now,
      updatedAt: now,
    };
    const starterCards = buildCardsFromTemplate(page.id, templateId);

    setPages((prev) => [...prev, page]);
    if (starterCards.length > 0) {
      setCards((prev) => [...prev, ...starterCards]);
    }
    setActivePageId(page.id);

    await upsertPage(page);
    for (const c of starterCards) {
      await upsertCard(c);
    }
  };

  const handleRenamePage = (pageId: string, title: string) => {
    const target = pages.find((p) => p.id === pageId);
    if (!target) return;
    const updated: PageRecord = { ...target, title, updatedAt: Date.now() };
    setPages((prev) => prev.map((p) => (p.id === pageId ? updated : p)));

    if (pageSaveTimers.current[pageId]) {
      window.clearTimeout(pageSaveTimers.current[pageId]);
    }
    pageSaveTimers.current[pageId] = window.setTimeout(() => {
      void upsertPage(updated);
    }, 280);
  };

  const handleDeletePage = async (pageId: string) => {
    if (spacePages.length <= 1) return;
    cancelPageSaves(new Set([pageId]));
    const nextPages = pages.filter((p) => p.id !== pageId);
    setPages(nextPages);
    setCards((prev) => prev.filter((c) => c.pageId !== pageId));

    if (activePageId === pageId) {
      const index = spacePages.findIndex((page) => page.id === pageId);
      const fallback = spacePages[index + 1] ?? spacePages[index - 1];
      setActivePageId(fallback?.id ?? "");
    }

    await deletePage(pageId);
  };

  const handleReorderPages = async (orderedIds: string[]) => {
    const orderMap = new Map(orderedIds.map((id, idx) => [id, idx]));
    setPages((prev) =>
      prev.map((p) =>
        p.spaceId === activeSpaceId && orderMap.has(p.id)
          ? { ...p, orderIndex: orderMap.get(p.id) ?? p.orderIndex }
          : p,
      ),
    );
    await reorderPages(activeSpaceId, orderedIds);
  };

  // Card handlers
  const handleAddCard = async (type: CardType) => {
    if (!activePage) return;
    const now = Date.now();
    const defaults = createDefaultCardPayload(type);
    const maxY = pageCards.reduce((acc, c) => Math.max(acc, c.y + c.h), 0);
    const card: CardRecord = {
      id: crypto.randomUUID(),
      pageId: activePage.id,
      type,
      title: defaults.title,
      showTitle: true,
      x: 0,
      y: maxY,
      w: defaults.w,
      h: defaults.h,
      tint: defaults.tint,
      data: defaults.data,
      createdAt: now,
      updatedAt: now,
    };

    setCards((prev) => [...prev, card]);
    setEditMode(true);
    await upsertCard(card);
  };

  const handleUpdateCard = (cardId: string, patch: Partial<CardRecord>) => {
    let nextCard: CardRecord | null = null;
    setCards((prev) =>
      prev.map((card) => {
        if (card.id !== cardId) return card;
        nextCard = { ...card, ...patch, updatedAt: Date.now() };
        return nextCard;
      }),
    );

    if (cardSaveTimers.current[cardId]) {
      window.clearTimeout(cardSaveTimers.current[cardId]);
    }
    cardSaveTimers.current[cardId] = window.setTimeout(() => {
      if (nextCard) {
        void upsertCard(nextCard);
      }
    }, 260);
  };

  const handleDuplicateCard = async (cardId: string) => {
    const source = cards.find((c) => c.id === cardId);
    if (!source) return;
    const now = Date.now();
    const clonedData = JSON.parse(JSON.stringify(source.data)) as CardRecord["data"];
    const maxY = pageCards.reduce((acc, c) => Math.max(acc, c.y + c.h), 0);
    const copy: CardRecord = {
      ...source,
      id: crypto.randomUUID(),
      title: source.title ? `${source.title} (Copy)` : "",
      x: source.x,
      y: maxY,
      data: clonedData,
      createdAt: now,
      updatedAt: now,
    };
    setCards((prev) => [...prev, copy]);
    await upsertCard(copy);
  };

  const handleDeleteCard = async (cardId: string) => {
    window.clearTimeout(cardSaveTimers.current[cardId]);
    delete cardSaveTimers.current[cardId];
    setCards((prev) => prev.filter((c) => c.id !== cardId));
    await deleteCard(cardId);
  };

  const handleCommitLayout = (patches: CardLayoutPatch[]) => {
    const patchMap = new Map(patches.map((p) => [p.id, p]));
    setCards((prev) =>
      prev.map((c) => {
        const patch = patchMap.get(c.id);
        return patch ? { ...c, ...patch } : c;
      }),
    );
    void updateCardsLayout(patches);
  };

  const handleCloseMinimize = async (remember: boolean) => {
    setCloseModalOpen(false);
    if (remember) {
      const next = { ...config, closeBehavior: "minimize" as const };
      setConfig(next);
      await saveConfig(next);
    }
    await hideToTray();
  };

  const handleCloseQuit = async (remember: boolean) => {
    setCloseModalOpen(false);
    if (remember) {
      const next = { ...config, closeBehavior: "quit" as const };
      setConfig(next);
      await saveConfig(next);
    }
    await quitApp();
  };

  return (
    <I18nProvider locale={config.locale}>
      <div
        className={`relative h-screen w-screen flex flex-col overflow-hidden petal-shell-bg ${
          hostPlatform === "windows" && !isMaximized
            ? "border border-[#E7CFD7]"
            : ""
        }`}
      >
        <SplashOverlay ready={ready} />

        <Topbar
          hostPlatform={hostPlatform}
          sidebarCollapsed={config.sidebarCollapsed}
          aiPanelCollapsed={config.aiPanelCollapsed}
          editMode={editMode}
          searchQuery={searchQuery}
          results={results}
          onSelectResult={({ spaceId, pageId, cardId, mediaId }) => {
            setActiveSpaceId(spaceId);
            setActivePageId(pageId);
            setSearchJump({ spaceId, pageId, cardId, mediaId, query: term });
          }}
          searchInputRef={searchInputRef}
          onToggleSidebar={() =>
            updateConfig({
              ...config,
              sidebarCollapsed: !config.sidebarCollapsed,
            })
          }
          onToggleAiPanel={() =>
            updateConfig({
              ...config,
              aiPanelCollapsed: !config.aiPanelCollapsed,
            })
          }
          onToggleEditMode={() => setEditMode((prev) => !prev)}
          onSearchChange={changeSearch}
          onAddCard={(type) => void handleAddCard(type)}
          onMaximizedChange={setIsMaximized}
        />

        <div className="flex-1 min-h-0 flex px-2 pb-2 overflow-hidden">
          {ready && (
            <>
              <Sidebar
                collapsed={config.sidebarCollapsed}
                width={config.sidebarWidth}
                spaces={spaces}
                activeSpaceId={activeSpaceId}
                pages={spacePages}
                activePageId={activePage?.id ?? ""}
                onWidthChange={(sidebarWidth) =>
                  setConfig((prev) => ({ ...prev, sidebarWidth }))
                }
                onWidthCommit={(sidebarWidth) =>
                  updateConfig({ ...config, sidebarWidth })
                }
                onSelectSpace={handleSelectSpace}
                onCreateSpace={(name, icon, accent) =>
                  void handleCreateSpace(name, icon, accent)
                }
                onRenameSpace={(id, name) => void handleUpdateSpace(id, { name })}
                onChangeSpaceAccent={(id, accent) => void handleUpdateSpace(id, { accent })}
                onDeleteSpace={(id) => void handleDeleteSpace(id)}
                onSelectPage={(pageId) => {
                  setActivePageId(pageId);
                  changeSearch("");
                }}
                onCreatePage={(title, tpl) => void handleCreatePage(title, tpl)}
                onRenamePage={handleRenamePage}
                onDeletePage={(id) => void handleDeletePage(id)}
                onReorderPages={(ids) => void handleReorderPages(ids)}
                onOpenSettings={() => setSettingsOpen(true)}
              />

              <MainCanvas
                spaceId={activeSpaceId}
                page={activePage}
                cards={pageCards}
                editMode={editMode}
                matchedCardIds={matchedCardIds}
                searchJump={searchJump}
                onRenamePage={handleRenamePage}
                onAddCard={(type) => void handleAddCard(type)}
                onUpdateCard={handleUpdateCard}
                onDuplicateCard={(id) => void handleDuplicateCard(id)}
                onDeleteCard={(id) => void handleDeleteCard(id)}
                onCommitLayout={handleCommitLayout}
                onOpenLightbox={(items, index) =>
                  setLightboxState({ items, index })
                }
              />

              <LumenPanel
                collapsed={config.aiPanelCollapsed}
                width={config.aiPanelWidth}
                chatModels={config.chatModels}
                activeChatModelId={config.activeChatModelId}
                hasApiKey={Boolean(config.openrouterApiKey.trim())}
                onWidthChange={(aiPanelWidth) =>
                  setConfig((prev) => ({ ...prev, aiPanelWidth }))
                }
                onWidthCommit={(aiPanelWidth) =>
                  updateConfig({ ...config, aiPanelWidth })
                }
                onSelectChatModel={(id) => {
                  const chosen = config.chatModels.find((m) => m.id === id);
                  updateConfig({
                    ...config,
                    activeChatModelId: id,
                    llmModel: chosen?.modelId ?? config.llmModel,
                  });
                }}
                onOpenSettings={() => setSettingsOpen(true)}
              />
            </>
          )}
        </div>

        <SettingsModal
          open={settingsOpen}
          hostPlatform={hostPlatform}
          config={config}
          dataDir={dataDir}
          onClose={() => setSettingsOpen(false)}
          onUpdateConfig={updateConfig}
        />

        <CloseBehaviorModal
          open={closeModalOpen}
          onMinimize={(remember) => void handleCloseMinimize(remember)}
          onQuit={(remember) => void handleCloseQuit(remember)}
          onCancel={() => setCloseModalOpen(false)}
        />

        <LightboxModal
          items={lightboxState.items}
          activeIndex={lightboxState.index}
          onClose={() => setLightboxState({ items: [], index: null })}
          onNavigate={(index) =>
            setLightboxState((prev) => ({ ...prev, index }))
          }
        />

        <PetalContextMenu />
      </div>
    </I18nProvider>
  );
}

export default App;

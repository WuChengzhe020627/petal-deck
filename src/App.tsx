import { firstPageId, neighborPage, validFolders } from "@/lib/folders";
import { rememberPage, startupPage } from "@/lib/lastPage";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { emit, listen, type UnlistenFn } from "@tauri-apps/api/event";
import { flushSync } from "react-dom";
import { decideOrganization, resolveStage, resolveWorkspacePlan, type Decision, type Message, type OrganizationResult } from "@/lib/chat";
import { organizationIssues, type Organization, type OrganizationAction } from "@/lib/pageOrganization";
import { planConflict, type WorkspacePlan } from "@/lib/workspacePlan";
import { deletionCount, mergeStage, stageMatches } from "@/lib/staging";
import { CloseBehaviorModal, type CloseChoice, type CloseMode } from "@/components/CloseBehaviorModal";
import { LumenRail } from "@/components/LumenRail";
import { MainCanvas } from "@/components/MainCanvas";
import { SettingsModal } from "@/components/SettingsModal";
import type { VaultAction } from "@/components/VaultSettings";
import { Sidebar } from "@/components/Sidebar";
import { SplashOverlay } from "@/components/SplashOverlay";
import { Topbar } from "@/components/Topbar";
import { LightboxModal } from "@/components/cards/LightboxModal";
import { PetalContextMenu } from "@/components/ui/PetalContextMenu";
import { usePetalScrollbars } from "@/hooks/usePetalScrollbars";
import { UnsavedEdits } from "@/hooks/useUnsavedEdit";
import { createDefaultCardPayload } from "@/data/cardDefaults";
import { appendPosition } from "@/lib/bentoLayout";
import {
  buildCardsFromTemplate,
  createSampleWorkspaceSeed,
} from "@/data/seed";
import { searchWorkspace, type SearchJump } from "@/lib/workspaceSearch";
import { dictionary, I18nProvider, rememberLanguage, startupLanguage, translate } from "@/i18n";
import { SaveQueue } from "@/lib/saveQueue";
import { warmMath } from "@/lib/renderMath";
import { useIndexedMatches } from "@/hooks/useIndexedMatches";
import { useOpenDocuments } from "@/hooks/useOpenDocuments";
import { detectHostPlatform, isTauriRuntime } from "@/lib/platform";
import {
  DEFAULT_APP_CONFIG,
  deleteCard,
  deletePage,
  deleteSpace,
  fileType,
  hideToTray,
  loadWorkspace,
  mediaFailure,
  quitApp,
  organizePages,
  saveConfig,
  storeMediaFile,
  seedWorkspace,
  updateCardsLayout,
  upsertCard,
  upsertPage,
  upsertSpace,
  type MediaUpload,
} from "@/lib/storage";
import type {
  AppConfig,
  FolderRecord,
  CardLayoutPatch,
  CardRecord,
  CardType,
  MediaItem,
  MediaCardData,
  WorkspaceSnapshot,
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
  const [cards, renderCards] = useState<CardRecord[]>([]);
  const liveCards = useRef(cards);
  // Asynchronous attachment writes can outlive the page that started them.
  const setCards = (next: CardRecord[] | ((prev: CardRecord[]) => CardRecord[])) => {
    liveCards.current = typeof next === "function" ? next(liveCards.current) : next;
    renderCards(liveCards.current);
  };
  const [saveError, setSaveError] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [saves] = useState(() => new SaveQueue(setSaveError));
  const [uploads, setUploads] = useState<Record<string, MediaUpload>>({});
  const [vaultVersion, setVaultVersion] = useState(0);
  const [vaultAction, setVaultAction] = useState<VaultAction | "install">();
  const vaultBusy = !!vaultAction;
  const [applying, setApplying] = useState(false);
  const [indexVersion, setIndexVersion] = useState(0);
  const documents = useOpenDocuments(saves, liveCards, (id, sizeBytes) => {
    // Patch just the metadata on all current copies, retaining any live edits.
    setCards(prev => prev.map(card => {
      if (card.type !== "media") return card;
      const data = card.data as MediaCardData;
      const owns = (item: MediaItem) => (item.assetId ?? item.id) === id;
      if (!data.items.some(owns)) return card;
      const items = data.items.map(item => owns(item) ? { ...item, sizeBytes } : item);
      return { ...card, data: { ...data, items } };
    }));
    setIndexVersion(version => version + 1);
  });
  const [lumenUnfinished, setLumenUnfinished] = useState(false);
  const [unsavedEdits, setUnsavedEdits] = useState(0);
  const closePrompt = unsavedEdits > 0 ? "edits" : lumenUnfinished ? "drafts" : "ask";
  const unfinished = closePrompt !== "ask";
  const [closing, setClosing] = useState(false);
  const closingNow = useRef(false);
  const busy = vaultBusy || applying || closing;
  const [config, setConfig] = useState<AppConfig>(() => ({ ...DEFAULT_APP_CONFIG, locale: startupLanguage() }));
  const [dataDir, setDataDir] = useState<string>("");
  const [ready, setReady] = useState(false);

  const [activeSpaceId, setActiveSpaceId] = useState<string>("");
  const [activePageId, setActivePageId] = useState<string>("");
  const livePages = useRef(pages);
  livePages.current = pages;
  const liveSpaces = useRef(spaces);
  liveSpaces.current = spaces;
  const [editMode, setEditMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchJump, setSearchJump] = useState<SearchJump | null>(null);
  const [find, setFind] = useState({ current: 0, total: 0 });
  const reportFind = useCallback((next: typeof find) => {
    setFind(previous => previous.current === next.current && previous.total === next.total ? previous : next);
  }, []);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [closeMode, setCloseMode] = useState<CloseMode | "failed">(null);
  const closeOrigin = useRef<HTMLElement | null>(null);
  const [isMaximized, setIsMaximized] = useState(false);

  const [lightboxState, setLightboxState] = useState<{
    items: MediaItem[];
    index: number | null;
  }>({ items: [], index: null });

  const searchInputRef = useRef<HTMLInputElement>(null);
  const t = (key: Parameters<typeof translate>[1], params?: Record<string, string>) =>
    translate(config.locale, key, params);

  const onNativeClose = useEffectEvent((quit: boolean) => {
    if (busy || closingNow.current) return;
    if (closeMode) {
      // The user may have hidden a window with a pending confirmation.
      if (quit) void emit("petal:exit-blocked").catch(() => window.focus());
      return;
    }
    closeOrigin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Native quit doesn't blur an active rename. Enqueue its write before
    // the final flush, without submitting explicit-save forms.
    if (closeOrigin.current?.closest("[data-save-on-blur]")) closeOrigin.current.blur();
    if (quit && !unfinished) void finishClose("quit");
    else {
      setCloseMode(closePrompt);
      // Quit may originate from the tray while the window is hidden.
      if (quit) void emit("petal:exit-blocked").catch(() => window.focus());
    }
  });

  useEffect(() => {
    let active = true;
    const listeners: UnlistenFn[] = [];
    const flush = () => { void saves.flush().catch(() => {}); };
    async function subscribe(event: string, quit: boolean) {
      const stop = await listen(event, () => {
        if (active) onNativeClose(quit);
      });
      if (active) listeners.push(stop);
      else stop();
    }
    async function bootstrap() {
      const snap = await loadWorkspace();
      if (!active) return;

      let loadedSpaces = snap.spaces;
      let loadedPages = snap.pages;
      let loadedCards = snap.cards;

      if (loadedSpaces.length === 0) {
        const seed = createSampleWorkspaceSeed();
        await seedWorkspace(seed.spaces, seed.pages, seed.cards);
        if (!active) return;
        loadedSpaces = seed.spaces;
        loadedPages = seed.pages;
        loadedCards = seed.cards;
      }

      const { spaceId, pageId: initialPage } = startupPage(loadedSpaces, loadedPages);
      // Only the visible page needs to be fully typeset on the first paint.
      if (loadedCards.some(c => c.pageId === initialPage && c.type === "note" &&
        "html" in c.data && c.data.html.includes("data-petal-math"))) {
        await warmMath();
        if (!active) return;
      }

      // Leave native quit available until the workspace and both handlers
      // are ready. A failed load must never persist the default config.
      if (isTauriRuntime()) {
        await Promise.all([
          subscribe("petal:close-requested", false),
          subscribe("petal:quit-requested", true),
        ]);
        if (!active) return;
        await emit("petal:frontend-ready");
        if (!active) return;
      } else {
        window.addEventListener("pagehide", flush);
      }

      setSpaces(loadedSpaces);
      setPages(loadedPages);
      setCards(loadedCards);
      setConfig({ ...snap.config, aiPanelCollapsed: true });
      setDataDir(snap.dataDir);
      setActiveSpaceId(spaceId);
      setActivePageId(initialPage);
      setReady(true);
    }

    void bootstrap().catch(() => { if (active) setLoadError(true); });
    return () => {
      active = false;
      for (const stop of listeners) stop();
      window.removeEventListener("pagehide", flush);
    };
  }, [saves]);

  useEffect(() => {
    if (!ready) return;
    rememberLanguage(config.locale);
    if (isTauriRuntime()) void emit("petal:locale", config.locale).catch(() => {});
  }, [ready, config.locale]);

  const persistConfigDebounced = useCallback((nextConfig: AppConfig) => {
    saves.schedule("config", () => saveConfig(nextConfig), 340);
  }, [saves]);

  const updateConfig = useCallback(
    (next: AppConfig) => {
      if (!ready) return;
      setConfig(next);
      persistConfigDebounced(next);
    },
    [persistConfigDebounced, ready],
  );

  const dialogOpen = !ready || busy || settingsOpen || !!closeMode || lightboxState.index !== null;

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      const mod = hostPlatform === "macos" ? e.metaKey && !e.ctrlKey : e.ctrlKey;
      if (dialogOpen) {
        if (mod && ["f", "[", "]"].includes(e.key.toLowerCase())) e.preventDefault();
        return;
      }
      if (e.key === "Escape" && searchQuery && !e.defaultPrevented) {
        setSearchQuery("");
        setSearchJump(null);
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
  }, [dialogOpen, hostPlatform, persistConfigDebounced, searchQuery]);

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

  useEffect(() => {
    if (ready) rememberPage(activeSpaceId, activePage?.id ?? "");
  }, [ready, activeSpaceId, activePage?.id]);

  const pageCards = useMemo(
    () => (activePage ? cards.filter((c) => c.pageId === activePage.id) : []),
    [cards, activePage],
  );

  const term = searchQuery.trim().replace(/\s+/g, " ");
  const { ranks, files, pending } = useIndexedMatches(term, cards, saves, activePageId);
  const results = useMemo(
    () => searchWorkspace(spaces, pages, cards, term, activePageId, ranks, files, config.locale),
    [spaces, pages, cards, term, activePageId, ranks, files, config.locale],
  );
  const matchedCardIds = useMemo(
    () => new Set(results.flatMap((hit) => hit.cardId ? [hit.cardId] : [])),
    [results],
  );

  const changeSearch = useCallback((value: string) => {
    setSearchQuery(value);
    setSearchJump(null);
  }, []);

  const cancelPageSaves = (pageIds: Set<string>) => {
    for (const id of pageIds) saves.cancel("page:" + id);
    for (const card of liveCards.current) {
      if (pageIds.has(card.pageId)) saves.cancel("card:" + card.id);
    }
  };

  const refreshWorkspace = (snap: WorkspaceSnapshot, restore: boolean) => {
    documents.reset();
    setIndexVersion(value => value + 1);
    setCards(snap.cards);
    if (!restore) return;
    // An earlier backup can reuse the current IDs. Remount editor and diagram state.
    setVaultVersion((value) => value + 1);
    setLumenUnfinished(false);
    const first = snap.spaces[0];
    setConfig({ ...snap.config, aiPanelCollapsed: true });
    setSpaces(snap.spaces);
    setPages(snap.pages);
    setActiveSpaceId(first?.id ?? "");
    setActivePageId(firstPageId(snap.pages, first?.id));
    setUploads({});
    setEditMode(false);
    changeSearch("");
  };

  // Space handlers
  const handleSelectSpace = (spaceId: string) => {
    setActiveSpaceId(spaceId);
    setActivePageId(firstPageId(pages, spaceId));
    changeSearch("");
  };

  const handleCreateSpace = (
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
      title: t("defaults.overview"),
      icon: "layout-grid",
      orderIndex: 0,
      createdAt: now,
      updatedAt: now,
    };

    setSpaces((prev) => [...prev, space]);
    setPages((prev) => [...prev, defaultPage]);
    setActiveSpaceId(space.id);
    setActivePageId(defaultPage.id);
    changeSearch("");

    saves.enqueue(() => seedWorkspace([space], [defaultPage], []));
  };

  const handleUpdateSpace = (spaceId: string, patch: Partial<Pick<SpaceRecord, "name" | "accent">>) => {
    const target = spaces.find((s) => s.id === spaceId);
    if (!target) return;
    const updated: SpaceRecord = { ...target, ...patch, updatedAt: Date.now() };
    setSpaces((prev) => prev.map((s) => (s.id === spaceId ? updated : s)));
    saves.enqueue(() => upsertSpace(updated));
  };

  const handleDeleteSpace = (spaceId: string) => {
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
      setActivePageId(firstPageId(remainingPages, nextSpace?.id));
    }

    saves.enqueue(() => deleteSpace(spaceId));
  };

  // Page handlers
  const handleCreatePage = (title: string, templateId: PageTemplateId, folderId?: string) => {
    const space = spaces.find((item) => item.id === activeSpaceId);
    if (!space || (folderId && !space.folders?.some((folder) => folder.id === folderId))) return;
    const now = Date.now();
    const page: PageRecord = {
      id: crypto.randomUUID(),
      spaceId: activeSpaceId,
      title,
      icon: "file-text",
      folderId,
      orderIndex: (spacePages.at(-1)?.orderIndex ?? -1) + 1,
      createdAt: now,
      updatedAt: now,
    };
    const starterCards = buildCardsFromTemplate(page.id, templateId, dictionary(config.locale));

    setPages((prev) => [...prev, page]);
    if (starterCards.length > 0) {
      setCards((prev) => [...prev, ...starterCards]);
    }
    setActivePageId(page.id);
    changeSearch("");

    saves.enqueue(() => seedWorkspace([], [page], starterCards));
  };

  const handleRenamePage = (pageId: string, title: string) => {
    const target = pages.find((p) => p.id === pageId);
    if (!target) return;
    const updated: PageRecord = { ...target, title, updatedAt: Date.now() };
    setPages((prev) => prev.map((p) => (p.id === pageId ? updated : p)));

    saves.schedule("page:" + pageId, () => upsertPage(updated), 280);
  };

  const handleDeletePage = (pageId: string) => {
    if (spacePages.length <= 1) return;
    cancelPageSaves(new Set([pageId]));
    const nextPages = pages.filter((p) => p.id !== pageId);
    setPages(nextPages);
    setCards((prev) => prev.filter((c) => c.pageId !== pageId));

    if (activePageId === pageId) {
      const fallback = neighborPage(spacePages, pageId);
      setActivePageId(fallback?.id ?? "");
    }

    saves.enqueue(() => deletePage(pageId));
  };

  const handleOrganize = (folders: FolderRecord[], proposed: PageRecord[]) => {
    const placements = new Map(proposed.map(({ id, folderId }, orderIndex) => [id, { orderIndex, folderId }]));
    if (proposed.length !== spacePages.length || placements.size !== proposed.length ||
      !spacePages.every(({ id }) => placements.has(id)) || !validFolders(folders, proposed)) return;

    setSpaces((prev) => prev.map((space) => space.id === activeSpaceId ? { ...space, folders } : space));
    setPages((prev) => prev.map((page) => page.spaceId === activeSpaceId
      ? { ...page, ...placements.get(page.id) } : page));
    // Flush a pending rename ahead of the atomic tree and order change.
    void saves.flush().catch(() => {});
    saves.enqueue(() => organizePages(activeSpaceId, folders, proposed));
  };

  // Card handlers
  const handleAddCard = (type: CardType) => {
    if (!activePage) return;
    const now = Date.now();
    const defaults = createDefaultCardPayload(type, dictionary(config.locale));
    const card: CardRecord = {
      id: crypto.randomUUID(),
      pageId: activePage.id,
      type,
      title: defaults.title,
      showTitle: true,
      ...appendPosition(pageCards, defaults.w),
      w: defaults.w,
      h: defaults.h,
      tint: defaults.tint,
      data: defaults.data,
      createdAt: now,
      updatedAt: now,
    };

    setCards((prev) => [...prev, card]);
    setEditMode(true);
    saves.enqueue(() => upsertCard(card));
  };

  const handleUpdateCard = (cardId: string, patch: Partial<CardRecord>) => {
    setCards((prev) =>
      prev.map((c) => c.id === cardId ? { ...c, ...patch, updatedAt: Date.now() } : c),
    );
    saves.schedule("card:" + cardId, async () => {
      const latest = liveCards.current.find((c) => c.id === cardId);
      if (latest) await upsertCard(latest);
    });
  };

  const dismissUpload = (cardId: string) => setUploads(prev => {
    if (!prev[cardId] || prev[cardId] === "busy") return prev;
    const next = { ...prev };
    delete next[cardId];
    return next;
  });

  const handleUpload = (cardId: string, files: (File | string)[], before?: string) => {
    if (!files.length || uploads[cardId] === "busy") return;
    setUploads((prev) => ({ ...prev, [cardId]: "busy" }));
    // Resolve a stable neighbor on each write so a multi-file insertion
    // preserves picker order, even while the user is on a different page.
    void saves.flush().catch(() => {});
    saves.enqueue(async () => {
      let failure: ReturnType<typeof mediaFailure> | undefined;
      let skipped = 0;
      for (const [i, file] of files.entries()) {
        const card = liveCards.current.find((c) => c.id === cardId);
        if (!card) break;
        try {
          const anchor = (card.data as MediaCardData).items.find(item => item.id === before);
          if (before !== undefined && !anchor) {
            failure ??= { reason: "missingTarget" };
            skipped += files.length - i;
            break;
          }
          // The gallery and the document list have independent display order.
          const beforeItemId = anchor && (typeof file === "string" ||
            fileType(file.name).startsWith("image/") === anchor.mimeType.startsWith("image/"))
            ? anchor.id : undefined;
          const item = await storeMediaFile({ spaceId: activeSpaceId, pageId: card.pageId, cardId, file, beforeItemId });
          const latest = liveCards.current.find((c) => c.id === cardId);
          if (!latest) break;
          const items = (latest.data as MediaCardData).items.slice();
          const index = items.findIndex(existing => existing.id === beforeItemId);
          items.splice(index < 0 ? items.length : index, 0, item);
          const data = { ...latest.data, items };
          const next = { ...latest, data, updatedAt: item.createdAt };
          if (!isTauriRuntime()) await upsertCard(next);
          setCards((prev) => prev.map((c) => c.id === cardId ? next : c));
        } catch (error) {
          failure ??= mediaFailure(file, error);
          skipped++;
        }
      }
      setUploads((prev) => {
        const next = { ...prev };
        if (failure) next[cardId] = { ...failure, skipped, total: files.length };
        else delete next[cardId];
        return next;
      });
    });
  };

  const handleDuplicateCard = (cardId: string) => {
    const source = cards.find((c) => c.id === cardId);
    if (!source) return;
    const now = Date.now();
    const clonedData = JSON.parse(JSON.stringify(source.data)) as CardRecord["data"];
    const maxY = pageCards.reduce((acc, c) => Math.max(acc, c.y + c.h), 0);
    const copy: CardRecord = {
      ...source,
      id: crypto.randomUUID(),
      title: source.title ? t("defaults.copied", { name: source.title }) : "",
      x: source.x,
      y: maxY,
      data: clonedData,
      createdAt: now,
      updatedAt: now,
    };
    setCards((prev) => [...prev, copy]);
    saves.enqueue(() => upsertCard(copy));
  };

  const handleDeleteCard = (cardId: string) => {
    saves.cancel("card:" + cardId);
    setCards((prev) => prev.filter((c) => c.id !== cardId));
    saves.enqueue(() => deleteCard(cardId));
  };

  const handleCommitLayout = (patches: CardLayoutPatch[]) => {
    const updatedAt = Date.now();
    const revisions = patches.map(p => ({ ...p, updatedAt }));
    const patchMap = new Map(revisions.map((p) => [p.id, p]));
    setCards((prev) =>
      prev.map((c) => {
        const patch = patchMap.get(c.id);
        return patch ? { ...c, ...patch } : c;
      }),
    );
    saves.enqueue(() => {
      const latest = new Map(liveCards.current.map(c => [c.id, c.updatedAt]));
      return updateCardsLayout(revisions.map(p => ({ ...p, updatedAt: latest.get(p.id) ?? p.updatedAt })));
    });
  };

  const revealCard = (spaceId: string, pageId: string, cardId: string, mediaId?: string) => {
    setSearchQuery("");
    setActiveSpaceId(spaceId);
    setActivePageId(pageId);
    setSearchJump({ spaceId, pageId, cardId, mediaId, query: "" });
  };

  // A completed decision can come from another window. After the save
  // barrier, refresh from storage without replaying an old proposal locally.
  async function readCommittedWorkspace() {
    const next = await loadWorkspace().catch(() => undefined);
    if (!next) {
      setReady(false);
      setLoadError(true);
      return;
    }
    setSpaces(next.spaces);
    setPages(next.pages);
    refreshWorkspace(next, false);
    if (!next.pages.some(p => p.id === activePageId && p.spaceId === activeSpaceId)) {
      const page = next.pages.find(p => p.spaceId === activeSpaceId) ?? next.pages[0];
      setActiveSpaceId(page?.spaceId ?? next.spaces[0]?.id ?? "");
      setActivePageId(page?.id ?? "");
      changeSearch("");
    }
    return next;
  }

  async function decideStage(message: Message, apply: boolean, confirmedDeletions: number): Promise<Decision> {
    const stage = message.stage;
    if (!stage || "kind" in stage || busy || closingNow.current || stage.status !== "pending") return "conflict";
    if (apply && deletionCount(stage) !== confirmedDeletions) return "conflict";
    const matches = () => livePages.current.some(p => p.id === stage.pageId && p.spaceId === stage.spaceId)
      && stageMatches(stage, liveCards.current);
    if (apply) {
      const notes = new Set(stage.changes.flatMap(c => c.before?.type === "note" ? [c.before.id] : []));
      for (const node of document.querySelectorAll<HTMLElement>(".petal-canvas .petal-prosemirror")) {
        const id = node.closest<HTMLElement>("[data-card-id]")?.dataset.cardId;
        if (id && notes.has(id) && !node.dispatchEvent(new Event("petal:check-note", { cancelable: true })))
          return "conflict";
      }
      if (!matches()) return "conflict";
    }
    // Editing remains available throughout generation. Close the remaining
    // check-to-commit window only during the user's explicit decision.
    flushSync(() => setApplying(true));
    try {
      return await saves.transaction(async () => {
        if (apply && !matches()) return "conflict";
        const status = await resolveStage(message.id, stage, apply, confirmedDeletions);
        if (status === "alreadyApplied") {
          const next = await readCommittedWorkspace();
          const id = stage.changes[0].after.id;
          if (apply && next?.cards.some(c => c.id === id && c.pageId === stage.pageId) &&
            next.pages.some(p => p.id === stage.pageId && p.spaceId === stage.spaceId))
            revealCard(stage.spaceId, stage.pageId, id);
          return "applied";
        }
        if (apply && status === "applied") {
          setCards(prev => mergeStage(stage, prev));
          revealCard(stage.spaceId, stage.pageId, stage.changes[0].after.id);
        }
        return status;
      });
    } finally { setApplying(false); }
  }

  async function organizeExisting(id: string, expected: Organization, next: Organization,
    action: OrganizationAction): Promise<OrganizationResult> {
    if (busy || closingNow.current) return "conflict";
    const applying = action === "apply";
    if (applying) flushSync(() => setApplying(true));
    try {
      return await saves.transaction(async () => {
        if (action !== "discard") {
          const { space, moved, issues } = organizationIssues(next, {
            spaces: liveSpaces.current, pages: livePages.current,
          });
          if (!space || issues.size || (applying && !moved.length)) return "conflict";
        }
        const { status, navigation } = await decideOrganization(id, expected, next, action);
        if (status === "applied" && navigation) {
          // Keep selection, scroll, editor history and in-memory cards. The
          // sidebar reveals the active page when its ancestor chain changes.
          setSpaces(navigation.spaces);
          setPages(navigation.pages);
        }
        return status;
      });
    } finally {
      if (applying) setApplying(false);
    }
  }

  async function decideWorkspace(id: string, plan: WorkspacePlan, apply: boolean): Promise<Decision> {
    if (busy || closingNow.current || plan.status !== "pending") return "conflict";
    flushSync(() => setApplying(true));
    try {
      return await saves.transaction(async () => {
        if (apply && planConflict(plan, {
          spaces: liveSpaces.current, pages: livePages.current, cards: liveCards.current,
        })) return "conflict";
        const result = await resolveWorkspacePlan(id, plan, apply);
        if (result === "applied") {
          const next = await readCommittedWorkspace();
          if (!next || !apply) return result;
          setEditMode(false);
          const destination = next.pages.find(p => p.id === plan.pages[0].id && p.spaceId === plan.target.id)
            ?? next.pages.find(p => p.spaceId === plan.target.id) ?? next.pages[0];
          const card = next.cards.find(c => c.pageId === destination?.id);
          if (destination && card) revealCard(destination.spaceId, destination.id, card.id);
          else {
            setActiveSpaceId(destination?.spaceId ?? "");
            setActivePageId(destination?.id ?? "");
            changeSearch("");
          }
        }
        return result;
      });
    } finally {
      setApplying(false);
    }
  }

  async function finishClose(choice: CloseChoice, remember = false) {
    if (busy || closingNow.current) return;
    if (choice === "discard" && closeMode !== "unsaved") return;
    closingNow.current = true;
    setClosing(true);
    function showCloseIssue(issue: "unsaved" | "failed") {
      setCloseMode(issue);
      // Wake a hidden window without making the recovery UI depend on IPC.
      void emit("petal:exit-blocked").catch(() => window.focus());
    }
    try {
      if (hostPlatform !== "macos" && remember && (choice === "minimize" || choice === "quit")) {
        updateConfig({ ...config, closeBehavior: choice });
      }
      if (choice === "retry") saves.retry();
      if (choice !== "discard") {
        try {
          await saves.flush();
        } catch {
          // Hiding retains the queue and its Retry banner in the webview.
          if (choice !== "minimize") {
            showCloseIssue("unsaved");
            return;
          }
        }
      }
      if (choice === "minimize") await hideToTray();
      else await quitApp();
      setCloseMode(null);
    } catch {
      showCloseIssue("failed");
    } finally {
      closingNow.current = false;
      setClosing(false);
    }
  }

  // A hidden WKWebView may not paint again before the next Dock Quit.
  // Restore the editor as soon as React removes inert, even without a frame.
  useLayoutEffect(() => {
    if (closeMode || closing) return;
    const origin = closeOrigin.current;
    closeOrigin.current = null;
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest("[inert]")) return;
    if (origin?.isConnected && !origin.closest("[inert]")) origin.focus({ preventScroll: true });
  }, [closeMode, closing]);

  return (
    <I18nProvider locale={config.locale}>
      {/* Only the inner viewports scroll. A focus reveal during a rail
          transition must never pan the entire shell or dismiss a menu. */}
      <div
        className={`relative h-screen w-screen flex flex-col overflow-clip petal-shell-bg ${
          hostPlatform === "windows" && !isMaximized
            ? "border border-[#E7CFD7]"
            : ""
        }`}
      >
        <SplashOverlay ready={ready || loadError} />
        {(saveError || loadError) && !closeMode && (
          <div role="alert" className="absolute z-[100] bottom-5 left-1/2 -translate-x-1/2 petal-popover flex items-center gap-3 rounded-[12px] px-4 py-2 text-[13px]">
            {t(loadError ? "storage.loadingFailed" : "storage.fail")}
            {loadError && isTauriRuntime() && (
              <button type="button" onClick={() => void finishClose("quit")}>{t("closeModal.quitApp")}</button>
            )}
            <button type="button" className="text-(--accent)" onClick={() => loadError ? window.location.reload() : saves.retry()}>
              {t("storage.retry")}
            </button>
          </div>
        )}

        <Topbar
          busy={busy || !!closeMode}
          updater={{
            ready,
            blocked: dialogOpen || closingNow.current,
            unfinished: unfinished || Object.values(uploads).includes("busy"),
            flush: () => saves.flush(),
            setLocked: locked => setVaultAction(locked ? "install" : undefined),
          }}
          hostPlatform={hostPlatform}
          sidebarCollapsed={config.sidebarCollapsed}
          aiPanelCollapsed={config.aiPanelCollapsed}
          editMode={editMode}
          searchQuery={searchQuery}
          activePageId={activePageId}
          results={results}
          indexPending={pending}
          find={find}
          onNavigate={(step) => setSearchJump({ spaceId: activeSpaceId, pageId: activePageId, query: term, step })}
          onSelectResult={({ spaceId, pageId, cardId, mediaId, revealTerm }) => {
            setActiveSpaceId(spaceId);
            setActivePageId(pageId);
            setSearchJump({ spaceId, pageId, cardId, mediaId, revealTerm, query: term });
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

        <div key={vaultVersion} inert={busy || !!closeMode} className="flex-1 min-h-0 flex px-2 pb-2 overflow-hidden">
          {ready && (
            <UnsavedEdits value={setUnsavedEdits}>
              <Sidebar
                searchJump={searchJump}
                collapsed={config.sidebarCollapsed}
                width={config.sidebarWidth}
                spaces={spaces}
                activeSpaceId={activeSpaceId}
                pages={spacePages}
                cards={cards}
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
                onCreatePage={handleCreatePage}
                onRenamePage={handleRenamePage}
                onDeletePage={(id) => void handleDeletePage(id)}
                onOrganize={handleOrganize}
                onOpenSettings={() => setSettingsOpen(true)}
              />

              <div className="petal-work-area flex min-w-0 flex-1 [container-type:inline-size]">
                <MainCanvas
                  page={activePage}
                  cards={pageCards}
                  editMode={editMode}
                  matchedCardIds={matchedCardIds}
                  searchJump={searchJump}
                  findQuery={term}
                  fileMatches={files}
                  onFind={reportFind}
                  uploads={uploads}
                  onUpload={handleUpload}
                  onDismissUpload={dismissUpload}
                  documents={documents}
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

                <LumenRail
                  config={config}
                  cards={cards}
                  pages={pages}
                  spaces={spaces}
                  pageId={activePage?.id ?? ""}
                  saves={saves}
                  vaultBusy={vaultAction === "import" || vaultAction === "reindex" || vaultAction === "install"}
                  onUnfinished={setLumenUnfinished}
                  indexVersion={indexVersion}
                  onResolve={decideStage}
                  onWorkspaceDecision={decideWorkspace}
                  onOrganizationDecision={organizeExisting}
                  onOpenPage={(spaceId, pageId) => {
                    if (!livePages.current.some(p => p.spaceId === spaceId && p.id === pageId)) return;
                    changeSearch("");
                    setActiveSpaceId(spaceId);
                    setActivePageId(pageId);
                  }}
                  onJump={hit => {
                    const card = liveCards.current.find(c => c.id === hit.cardId);
                    if (!card) return;
                    const mediaId = card.type === "media" ? (card.data as MediaCardData).items
                      .find(item => (item.assetId ?? item.id) === hit.assetId)?.id : undefined;
                    revealCard(hit.spaceId, hit.pageId, hit.cardId, mediaId);
                  }}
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
              </div>
            </UnsavedEdits>
          )}
        </div>

        <SettingsModal
          open={settingsOpen}
          hostPlatform={hostPlatform}
          config={config}
          dataDir={dataDir}
          busy={vaultBusy || closing || !!closeMode}
          unfinished={unfinished}
          onBusy={setVaultAction}
          flush={() => saves.flush()}
          onRefresh={refreshWorkspace}
          onClose={() => setSettingsOpen(false)}
          onUpdateConfig={updateConfig}
        />

        <CloseBehaviorModal
          mac={hostPlatform === "macos"}
          mode={closeMode === "failed" ? closePrompt : closeMode}
          failed={closeMode === "failed"}
          pending={closing}
          onChoose={(choice, remember) => void finishClose(choice, remember)}
          onCancel={() => {
            if (closingNow.current) return;
            setCloseMode(null);
          }}
        />

        <LightboxModal
          blocked={busy || !!closeMode}
          items={lightboxState.items}
          activeIndex={lightboxState.index}
          onClose={() => setLightboxState({ items: [], index: null })}
          onNavigate={(index) =>
            setLightboxState((prev) => ({ ...prev, index }))
          }
        />

        <PetalContextMenu blocked={busy || !!closeMode} />
      </div>
    </I18nProvider>
  );
}

export default App;

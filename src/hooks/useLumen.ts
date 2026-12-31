import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { AppConfig, CardRecord, MediaItem, PageRecord, SpaceRecord } from "@/types/workspace";
import type { SaveQueue } from "@/lib/saveQueue";
import { limitText } from "@/lib/limitText";
import {
  appendTurn,
  changeChat,
  citedIds,
  listChats,
  loadChat,
  reviseWorkspacePlan,
  type Message,
  type Decision,
  type OrganizationResult,
  type Session,
  type Citation,
} from "@/lib/chat";
import {
  attachmentIssue,
  contentVersion,
  EmbeddingBatches,
  pageOverview,
  pickLumenFiles,
  prepareVersions,
  readAttachment,
  readMaterial,
  redact,
  retrieve,
  sourceCard,
  verifiedSources,
  type Attachment,
  type FileIssue,
} from "@/lib/knowledge";
import { asksForPageOverview } from "@/lib/lumenTerms";
import { buildRequest, errorFor, planMode, streamAnswer, StreamError, type StreamIssue } from "@/lib/lumenStream";
import { planConflict, planFromResponse, type PlanAction, type WorkspacePlan } from "@/lib/workspacePlan";
import { cachedPageGroups } from "@/lib/pageGroups";
import {
  organizationFromResponse, organizationRequest, organizeIntent, sameTarget,
  type Organization, type OrganizationAction, type OrganizationInput,
} from "@/lib/pageOrganization";
import { generatePages, PlanError, type PlanIssue } from "@/lib/planGeneration";
import { useChatDrafts } from "./useChatDrafts";
import { usePlanDrafts } from "./usePlanDrafts";
import { searchWeb, WebSearchError, type WebResult } from "@/lib/lumenWeb";
import { makeStage, NoteMatchError } from "@/lib/staging";
import { isTauriRuntime } from "@/lib/platform";
import { warmMath } from "@/lib/renderMath";
import { dictionary, useI18n } from "@/i18n";

export interface LumenContext {
  config: AppConfig;
  cards: CardRecord[];
  pages: PageRecord[];
  spaces: SpaceRecord[];
  pageId: string;
  saves: SaveQueue;
  vaultBusy: boolean;
  indexVersion: number;
  onJump: (hit: Citation) => void;
  onOpenPage: (spaceId: string, pageId: string) => void;
  onResolve: (message: Message, apply: boolean, confirmedDeletions: number) => Promise<Decision>;
  onWorkspaceDecision: (id: string, plan: WorkspacePlan, apply: boolean) => Promise<Decision>;
  onOrganizationDecision: (id: string, expected: Organization, next: Organization,
    action: OrganizationAction) => Promise<OrganizationResult>;
}

// A write can succeed before the reply or the workspace refresh fails.
// Keep the proposal available for a manual, idempotent retry.
const decisionErrors = {
  apply: "applyFailed",
  discard: "discardFailed",
  save: "saveFailed",
  generate: "storage",
} as const;
type DecisionIssue = typeof decisionErrors[PlanAction];

type Issue =
  | "planTopic"
  | "organizePrivate"
  | "organizeInvalid"
  | "organizeChanged"
  | "organizeLong"
  | "planChanged"
  | FileIssue
  | StreamIssue
  | DecisionIssue
  | "invalidStage"
  | "ambiguousEdit"
  | "missing"
  | "fileScope"
  | "pickerFailed"
  | "needKey"
  | "webFailed"
  | "webEmpty"
  | "onlineModel";

export function useLumen(ctx: LumenContext) {
  const { t } = useI18n();
  const { config, cards, pages, pageId, saves, vaultBusy, indexVersion } = ctx;
  const [sessions, setSessions] = useState<Session[]>([]);
  const [current, setCurrent] = useState<Session>();
  const [messages, setMessages] = useState<Message[]>([]);
  const reviews = usePlanDrafts(sessions);
  const { input, dispatch, scope, changeScope, switchDraft, hasDraft, unfinished } = useChatDrafts(current, sessions);
  const { text: draft, files, web } = input.draft;
  const queued = input.state === "queued";
  const [searching, setSearching] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const readingFile = useRef(false);
  const [error, setError] = useState<Issue>();
  const [conflict, setConflict] = useState("");
  const [generating, setGenerating] = useState("");
  const [picking, setPicking] = useState<{ space: SpaceRecord; key: string }>();
  const [planFailure, setPlanFailure] = useState<{ id: string; issue: PlanIssue | DecisionIssue }>();
  const [busy, setBusy] = useState(false);
  const [stream, setStream] = useState<string>();
  const [index, setIndex] = useState<"indexing" | "fallback">();
  const [preparingIndex, setPreparingIndex] = useState(false);
  const [batches] = useState(() => new EmbeddingBatches());
  const indexScope = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const latest = useRef(ctx);
  const locked = useRef(false);
  const key = config.openrouterApiKey.trim();
  const filter = scope === "page" ? pageId : null;
  const overview = !!filter && !web && !files.length && asksForPageOverview(draft, messages.length > 0 || stream !== undefined);
  const open = !config.aiPanelCollapsed;
  const [verified, setVerified] = useState<Set<Citation>>(new Set());

  // A queued turn must see the just-committed history, current cards and
  // latest draft, never a closure captured when the previous stream began.
  const sendQueued = useEffectEvent(() => {
    void send();
  });
  useLayoutEffect(() => {
    const previous = latest.current.config;
    const pageChanged = latest.current.pageId !== pageId;
    latest.current = ctx;
    const invalidate =
      vaultBusy ||
      previous.openrouterApiKey.trim() !== key ||
      previous.semanticSearch !== config.semanticSearch ||
      previous.embeddingModel !== config.embeddingModel;
    if (invalidate || (generating && previous.llmModel !== config.llmModel)) controller.current?.abort();
    if (queued) {
      if (invalidate || pageChanged || !pageId || !open || previous.llmModel !== config.llmModel)
        dispatch({ type: "pause" });
      else if (!busy && !attaching) sendQueued();
    }
  });
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      controller.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (!open) return;
    // Warm the local renderer before the first streamed math block arrives.
    void warmMath();
    let active = true;
    void listChats()
      .then((rows) => {
        if (active && !locked.current) setSessions(rows);
      })
      .catch(() => {
        if (active) setError("storage");
      });
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    let active = true;
    const all = messages.flatMap((m) => m.citations.sources);
    const task = new AbortController();
    void verifiedSources(all)
      .then(async hits => {
        if (!active) return;
        await prepareVersions(hits.filter(hit => hit.contentVersion), latest.current.cards, task.signal);
        if (active) setVerified(new Set(hits));
      })
      .catch(() => {
        if (active) setVerified(new Set());
      });
    return () => {
      active = false;
      task.abort();
    };
  }, [messages, indexVersion]);

  // Invalidate on the very first edit. If Undo restores identical evidence,
  // check it after typing settles without querying SQLite on each keystroke.
  useEffect(() => {
    if (!verified.size) return;
    const task = new AbortController();
    const timer = window.setTimeout(() => {
      const work = prepareVersions([...verified].filter(hit => hit.contentVersion), cards, task.signal);
      void work?.then(() => {
        if (!task.signal.aborted) setVerified(new Set(verified));
      }).catch(() => { /* Unverified citations remain disabled. */ });
    }, 250);
    return () => {
      clearTimeout(timer);
      task.abort();
    };
  }, [cards, verified]);

  // Closing the panel stops polling. Let a previously submitted batch
  // finish unless its scope, credentials, model or vault became invalid.
  useLayoutEffect(() => {
    setPreparingIndex(false);
    return () => {
      indexScope.current++;
      batches.cancel();
    };
  }, [
    batches, config.semanticSearch, config.embeddingModel, key, filter, vaultBusy,
  ]);

  useEffect(() => {
    setIndex(undefined);
    if (
      !isTauriRuntime() ||
      !open ||
      !config.semanticSearch ||
      !config.embeddingModel ||
      !key ||
      vaultBusy ||
      picking ||
      busy ||
      !pageId
    )
      return;
    const task = new AbortController();
    const { signal } = task;
    const timer = window.setTimeout(async () => {
      try {
        await saves.flush();
        const started = () => setIndex("indexing");
        while (!signal.aborted) {
          const progress = await batches.run(config, filter, signal, started);
          if (progress === "advanced") continue;
          if (!signal.aborted) setIndex(progress === "stalled" ? "fallback" : undefined);
          break;
        }
      } catch {
        if (!signal.aborted) setIndex("fallback");
      }
    }, 900);
    return () => {
      clearTimeout(timer);
      task.abort();
    };
  }, [
    open,
    config.semanticSearch,
    config.embeddingModel,
    key,
    filter,
    pageId,
    vaultBusy,
    picking,
    busy,
    cards,
    saves,
    batches,
    indexVersion,
  ]);

  function lock() {
    if (locked.current || readingFile.current || latest.current.vaultBusy) return false;
    locked.current = true;
    setBusy(true);
    setError(undefined);
    return true;
  }
  function unlock() {
    locked.current = false;
    setBusy(false);
  }

  function showChat(session?: Session, rows: Message[] = [], discardCurrent = false) {
    switchDraft(session, discardCurrent);
    setCurrent(session);
    setMessages(rows);
    setError(undefined);
    setConflict("");
    setPicking(undefined);
    setPlanFailure(undefined);
  }

  async function select(session?: Session) {
    if (!lock()) return;
    try {
      const rows = session ? await loadChat(session) : [];
      const changed = session && reviews.cache.reconcile(session.id, rows);
      showChat(session, rows);
      if (changed) setError("planChanged");
    } catch {
      setError("storage");
    } finally {
      unlock();
    }
  }

  async function modify(id: string, name?: string) {
    if (!lock()) return;
    try {
      const title = name && redact(name.trim(), key);
      if (name !== undefined && !title) return;
      await saves.transaction(() => changeChat(id, title));
      if (!title) reviews.cache.prune((_, entry) => entry.sessionId !== id);
      if (id === current?.id) {
        if (title) setCurrent({ ...current, title });
        else showChat(undefined, [], true);
      }
      setSessions(await listChats());
    } catch {
      setError("storage");
    } finally {
      unlock();
    }
  }

  async function attach(input: (File | MediaItem)[] | "windowsPicker", cardId?: string) {
    if (
      !input.length || generating ||
      queued ||
      readingFile.current ||
      latest.current.vaultBusy ||
      (locked.current && !controller.current)
    )
      return;
    readingFile.current = true;
    setAttaching(true);
    setError(undefined);
    try {
      // Match the native picker. Read one at a time, then expose the
      // selection to the draft only after every attachment is usable.
      const remaining = 4 - files.length;
      let selected: Attachment[];
      if (input === "windowsPicker") selected = await pickLumenFiles(remaining);
      else {
        if (input.length > remaining) return setError("fileCount");
        selected = [];
        for (const source of input) {
          selected.push(await readAttachment(source, cardId));
          if (!mounted.current) return;
        }
      }
      if (mounted.current && selected.length) dispatch({ type: "attach", files: selected });
    } catch (e) {
      setError(attachmentIssue(e) ?? (input === "windowsPicker" ? "pickerFailed" : "fileReadFailed"));
    } finally {
      readingFile.current = false;
      setAttaching(false);
    }
  }

  function submit() {
    if (queued || readingFile.current || latest.current.vaultBusy) return;
    if (stream !== undefined) {
      if (controller.current && !controller.current.signal.aborted && pageId && open)
        dispatch({ type: "queue" });
    } else void send();
  }

  async function send(organization?: OrganizationInput) {
    const query = redact(draft.trim(), key);
    const mode = planMode(query);
    if (mode && !/\s/.test(query)) {
      setError("planTopic");
      dispatch({ type: "pause" });
      return;
    }
    const page = pages.find((p) => p.id === pageId);
    if (!page || !query || !key || /:online(?=:|$)/i.test(config.llmModel.trim())) {
      dispatch({ type: "pause" });
      if (!key) setError("needKey");
      else if (page && query) setError("onlineModel");
      return;
    }
    const origin = ctx.spaces.find(s => s.id === page.spaceId);
    const organize = organizeIntent(query);
    if (organize || organization) {
      // The send button opens a local preflight first, even for queued
      // requests. Never carry regular retrieval or web scope into this call.
      dispatch({ type: "pause" });
      if (!organize || !origin || (organization && !sameTarget(origin, organization.target))) {
        setError("planChanged");
        return;
      }
      if (files.length || web) {
        setError("organizePrivate");
        return;
      }
      if ([...query].length > 1200) {
        setError("organizeLong");
        return;
      }
      if (!organization) {
        setError(undefined);
        // Reopening during the previous sheet's exit still needs fresh consent.
        setPicking({ space: origin, key: crypto.randomUUID() });
        return;
      }
    }
    if (!lock()) return;
    const task = new AbortController();
    controller.current = task;
    const { signal } = task;
    // React card updates are immutable. This snapshot precedes both the save
    // barrier and the provider request. Never rebuild it from a late answer.
    const baseline = cards;
    // Sending a question fixes its evidence scope. Navigating away (even
    // briefly) retires permission to start further batches for that page.
    const scopeAtSend = indexScope.current;
    const nextBatch = () => {
      if (indexScope.current !== scopeAtSend || latest.current.config.aiPanelCollapsed) return;
      return batches.run(config, filter, signal, () => setPreparingIndex(true));
    };
    const now = Date.now();
    const session: Session = {
      id: current?.id ?? crypto.randomUUID(),
      title: current?.title ?? limitText(query.replace(/\s+/g, " "), 60),
      createdAt: current?.createdAt ?? now,
      updatedAt: now,
      scope,
      pageId,
      spaceId: page.spaceId,
    };
    const user: Message = {
      id: crypto.randomUUID(),
      sessionId: session.id,
      role: "user",
      content: query,
      stage: null,
      createdAt: now,
      citations: { scope, pageId, sources: [], organization: organize, files: files.map((f) => redact(f.name, key)), searched: web },
    };
    const pending: Message = {
      id: crypto.randomUUID(),
      sessionId: session.id,
      role: "assistant",
      content: "",
      stage: null,
      createdAt: now + 1,
      citations: { scope, pageId, sources: [], organization: organize },
    };
    let partial = "";
    let stored = false;
    let failure: Issue = "storage";
    let frame = 0;
    let shown = 0;
    const progress = (text: string) => {
      partial = text;
      if (frame) return;
      const tick = () => {
        shown = Math.min(partial.length, shown + Math.max(2, Math.ceil((partial.length - shown) / 8)));
        if (/[\uD800-\uDBFF]/.test(partial[shown - 1] ?? "") && shown < partial.length) shown++;
        setStream(partial.slice(0, shown));
        frame = shown < partial.length ? requestAnimationFrame(tick) : 0;
      };
      frame = requestAnimationFrame(tick);
    };
    const persist = async (data: Partial<Message>, meta: Partial<Message["citations"]>) => {
      const reply: Message = {
        ...pending,
        createdAt: Math.max(now + 1, Date.now()),
        citations: { ...pending.citations, ...meta },
        ...data,
      };
      const updated = { ...session, updatedAt: reply.createdAt };
      await saves.transaction(async () => {
        if (!mounted.current || latest.current.vaultBusy) throw new Error();
        if (!meta.stopped) signal.throwIfAborted();
        // The provider has finished. Close cancellation before starting the
        // atomic message append, which is no longer part of the stream.
        cancelAnimationFrame(frame);
        controller.current = null;
        // Keep the exact same reply mounted across the write. No staging
        // controls or citation links become active before the commit.
        setMessages([...messages, user, { ...pending, content: reply.content }]);
        setStream(undefined);
        await appendTurn(updated, user, reply, !current);
        stored = true;
      });
      setSessions((prev) => [updated, ...prev.filter((s) => s.id !== updated.id)]);
      setCurrent(updated);
      setMessages([...messages, user, reply]);
    };
    // Show the question immediately, but keep this turn out of history
    // until both messages can be committed in a single write.
    setMessages([...messages, user, pending]);
    setStream("");
    dispatch({ type: "start" });
    try {
      if (organization) {
        await saves.flush();
        signal.throwIfAborted();
        if (organization.similarPages?.length) {
          // Only send relationships the user actually saw. The local index
          // may have changed in another window since the picker opened.
          failure = "organizeChanged";
          if (!config.semanticSearch || !isTauriRuntime()) throw new Error();
          const live = await cachedPageGroups(organization.target.id, config.embeddingModel, organization.pages);
          signal.throwIfAborted();
          if (JSON.stringify(live.groups) !== JSON.stringify(organization.similarPages)) throw new Error();
        }
        failure = "organizeInvalid";
        const request = organizationRequest(organization, config.llmModel, query, config.locale);
        if (JSON.stringify(organization).includes(key) || JSON.stringify(request).includes(key)) throw new Error();
        failure = "network";
        const { answer, operations } = await streamAnswer(request, key, signal, progress);
        signal.throwIfAborted();
        failure = "organizeInvalid";
        const stage = organizationFromResponse(organization, config.llmModel, operations);
        if (JSON.stringify(stage).includes(key)) throw new Error();
        failure = "storage";
        await persist({ content: answer, stage }, {});
        dispatch({ type: "pause" });
        return;
      }
      const attached: Citation[] = [];
      for (const f of files) {
        if (!f.cardId) continue;
        const card = cards.find((c) => c.id === f.cardId);
        const owner = pages.find((p) => p.id === card?.pageId);
        if (!owner || !card || (filter && owner.id !== filter)) {
          setError("fileScope");
          return;
        }
        attached.push({
          id: f.revision ?? f.assetId!,
          cardId: card.id,
          assetId: f.assetId!,
          content: redact(f.name, key),
          spaceId: owner.spaceId,
          pageId: owner.id,
          revision: card.updatedAt,
          number: attached.length + 1,
        });
      }
      failure = "fileReadFailed";
      const materials = [];
      for (const file of files) materials.push(await readMaterial(file, query, signal));
      signal.throwIfAborted();
      failure = "storage";
      await saves.flush();
      signal.throwIfAborted();
      let results: WebResult[] = [];
      if (web) {
        // Only the redacted question is visible to the search pass. Private
        // history, attachments and workspace hits stay in the synthesis pass.
        failure = "webFailed";
        setSearching(true);
        results = await searchWeb(mode ? query.replace(/^\/\w+\s+/, "") : query, config.llmModel, key, signal);
        setSearching(false);
        signal.throwIfAborted();
        if (!results.length) {
          setError("webEmpty");
          return;
        }
        failure = "storage";
      }
      const {
        hits,
        fallback,
        partial: incomplete,
      } = overview
        ? await pageOverview(page, baseline, config.locale)
        : await retrieve(query, filter, config, baseline, pages, signal, nextBatch);
      setPreparingIndex(false);
      const sources = [...attached];
      const verifiedFiles = await verifiedSources(attached);
      const live = latest.current;
      if (
        verifiedFiles.length !== attached.length ||
        attached.some((c) => !sourceCard(c, live.cards, live.pages))
      ) {
        setError("fileScope");
        return;
      }
      for (const hit of hits) {
        const original = baseline.find((c) => c.id === hit.cardId);
        if (!original || sources.length >= 8 || (filter && hit.pageId !== filter)) continue;
        const source = { ...hit, revision: original.updatedAt, number: sources.length + 1 };
        if (sourceCard(source, live.cards, live.pages)) sources.push(source);
      }
      signal.throwIfAborted();
      failure = "network";
      const request = buildRequest(
        config,
        session,
        messages,
        query,
        sources,
        materials,
        baseline,
        incomplete || fallback,
        results,
        overview,
      );
      const { answer, operations } = await streamAnswer(request.body, key, signal, progress);
      signal.throwIfAborted();
      failure = "invalidStage";
      const plan = !overview && origin ? planFromResponse(operations, origin, config.llmModel) : undefined;
      if (mode && operations.length && (!plan || plan.target.fresh !== (mode === "new"))) throw new Error();
      const stage = plan ?? (!overview && operations.length
        ? makeStage(operations, page.spaceId, pageId, baseline, request.permissions, dictionary(config.locale))
        : null);
      if (stage && JSON.stringify(stage).includes(key)) throw new Error();
      const ids = citedIds(answer);
      const used = sources.filter((s) => ids.has(String(s.number)));
      // Bind evidence to the request snapshot, never an edit made mid-stream.
      // Older webviews without SubtleCrypto keep the exact timestamp check.
      try { await prepareVersions(used, baseline, signal); }
      catch { signal.throwIfAborted(); }
      const citations = used.map(s => {
        const original = baseline.find(card => card.id === s.cardId);
        return {
          ...s,
          contentVersion: original && contentVersion(original, s.assetId),
          content: limitText(redact(s.content, key), 160),
        };
      });
      failure = "storage";
      await persist(
        { content: answer, stage },
        {
          sources: citations,
          searched: web,
          web: results
            .filter((s) => ids.has("W" + s.number))
            .map(({ number, title, url }) => ({ number, title, url })),
          fallback,
          partial: incomplete,
          empty: !plan && !web && !incomplete && !fallback && !sources.length && !files.length,
        },
      );
      // Let the user review a proposed edit before the next request reads
      // the canvas. Never assume an unapplied preview has taken effect.
      if (stage) dispatch({ type: "pause" });
    } catch (e) {
      if (!mounted.current || latest.current.vaultBusy) return;
      if (signal.aborted && signal.reason === "stopped") {
        try {
          await persist({ content: partial }, { stopped: true });
          dispatch({
            type: "recover",
            reason: "stopped",
            request: { text: query, files, web },
            attaching: readingFile.current,
          });
        } catch {
          setError("storage");
        }
      } else if (!signal.aborted) {
        if (e instanceof WebSearchError && [401, 402, 403, 429].includes(e.status))
          setError(errorFor(e.status).code);
        else if (e instanceof NoteMatchError) setError("ambiguousEdit");
        else if (failure === "fileReadFailed") setError(attachmentIssue(e) ?? failure);
        else setError(e instanceof StreamError ? e.code : failure);
      }
    } finally {
      task.abort();
      if (!stored) {
        setMessages(messages);
        dispatch({
          type: "recover",
          reason: "failed",
          request: { text: query, files, web },
          attaching: readingFile.current,
        });
      }
      setSearching(false);
      setPreparingIndex(false);
      cancelAnimationFrame(frame);
      controller.current = null;
      setStream(undefined);
      unlock();
    }
  }

  async function decide(message: Message, apply: boolean, confirmedDeletions: number) {
    if (!lock()) return;
    try {
      const status = await ctx.onResolve(message, apply, confirmedDeletions);
      if (status === "conflict") {
        setConflict(message.id);
        return;
      }
      setMessages((prev) =>
        prev.map((m) => (m === message && m.stage ? { ...m, stage: { ...m.stage, status } } : m)),
      );
      setConflict("");
    } catch {
      setError(apply ? "applyFailed" : "discardFailed");
    } finally {
      unlock();
    }
  }

  async function reviewMoves(message: Message, draft: Organization, action: OrganizationAction) {
    const expected = message.stage;
    if (!expected || !("kind" in expected) || expected.kind !== "organization" ||
        expected.status !== "pending" || !lock()) return;
    setPlanFailure(undefined);
    try {
      if (action !== "discard" && key && JSON.stringify(draft).includes(key)) throw new PlanError("planInvalid");
      const status = await ctx.onOrganizationDecision(message.id, expected, draft, action);
      if (status === "conflict") throw new PlanError("planChanged");
      const stage = status === "saved" ? draft : { ...draft, status };
      setMessages(prev => prev.map(m => m.id === message.id ? { ...m, stage } : m));
    } catch (error) {
      setPlanFailure({ id: message.id, issue: error instanceof PlanError ? error.issue : decisionErrors[action] });
    } finally {
      unlock();
    }
  }

  async function runPlan(message: Message, draft: WorkspacePlan, action: PlanAction) {
    if (!message.stage || !("kind" in message.stage) || message.stage.kind !== "workspace" ||
        message.stage.status !== "pending" || !lock()) return;
    let stored = message.stage;
    const id = message.id;
    const task = new AbortController();
    const signal = task.signal;
    setPlanFailure(undefined);
    const publish = (next: WorkspacePlan) => {
      stored = next;
      setMessages(prev => prev.map(m => m.id === id ? { ...m, stage: next } : m));
    };
    const check = (plan: WorkspacePlan) => {
      const issue = planConflict(plan, latest.current);
      if (issue) throw new PlanError(issue);
    };
    const save = async (next: WorkspacePlan) => {
      if (key && JSON.stringify(next).includes(key)) throw new PlanError("planInvalid");
      const outcome = await saves.transaction(async () => {
        if (!mounted.current || latest.current.vaultBusy) throw new Error();
        return reviseWorkspacePlan(id, stored, next);
      });
      if (outcome !== "saved") throw new PlanError("planChanged");
      publish(next);
    };
    try {
      if (action === "discard" || action === "apply") {
        if (action === "apply") {
          if (JSON.stringify(stored) !== JSON.stringify(draft) || (key && JSON.stringify(stored).includes(key)))
            throw new PlanError("planInvalid");
          check(stored);
        }
        const status = await ctx.onWorkspaceDecision(id, stored, action === "apply");
        if (status === "conflict") throw new PlanError("planChanged");
        publish({ ...stored, status });
        return;
      }
      if (action === "generate") {
        if (!key) throw new PlanError("needKey");
        if (draft.model !== config.llmModel) throw new PlanError("planModel");
        check(draft);
        controller.current = task;
        setGenerating(id);
      }
      if (JSON.stringify(stored) !== JSON.stringify(draft)) await save(draft);
      if (action === "save") return;
      await generatePages({
        plan: stored, key, locale: config.locale, signal, check, save,
        evidence: async () => {
          const verified = await verifiedSources(message.citations.sources);
          await prepareVersions(verified.filter(c => c.contentVersion), latest.current.cards, signal);
          const live = latest.current;
          return {
            sources: verified.filter(c => sourceCard(c, live.cards, live.pages)),
            web: message.citations.web ?? [],
          };
        },
      });
    } catch (error) {
      const issue = signal.aborted ? "planPaused" : error instanceof PlanError ? error.issue : decisionErrors[action];
      setPlanFailure({ id, issue });
    } finally {
      controller.current = null;
      setGenerating("");
      unlock();
    }
  }

  async function jump(hit: Citation) {
    try {
      const [valid] = await verifiedSources([hit]);
      const live = latest.current;
      if (valid && sourceCard(hit, live.cards, live.pages)) {
        live.onJump(hit);
        return;
      }
    } catch {
      /* A failed lookup cannot authorize a stale jump. */
    }
    setError("missing");
  }

  return {
    sessions,
    current,
    reviews: reviews.cache,
    hasDraft: (id?: string) => hasDraft(id) || (id !== undefined && reviews.dirty.has(id)),
    unfinished: unfinished || busy || attaching,
    select,
    modify,
    messages,
    draft,
    setDraft: (text: string) => dispatch({ type: "change", patch: { text } }),
    send: submit,
    busy: busy || attaching,
    composerLocked: queued || attaching || (busy && stream === undefined),
    queued,
    paused: input.state === "paused",
    alternate: input.alternate,
    editQueued: () => dispatch({ type: "edit" }),
    removeQueued: () => dispatch({ type: "clear" }),
    swapDraft: () => {
      setError(undefined);
      dispatch({ type: "swap" });
    },
    dismissDraft: () => dispatch({ type: "dismiss" }),
    web,
    toggleWeb: () => dispatch({ type: "change", patch: { web: !web } }),
    searching,
    stream,
    stop: () => controller.current?.abort("stopped"),
    scope,
    changeScope,
    verified,
    files,
    attach,
    pickerFailed: () => setError("pickerFailed"),
    remove: (i: number) => dispatch({ type: "change", patch: { files: files.filter((_, n) => n !== i) } }),
    error: error && t(`lumen.${error}`),
    settingsHelp: error === "needKey" || error === "key" || error === "model" || error === "onlineModel",
    clear: () => setError(undefined),
    index: preparingIndex ? ("indexing" as const) : index,
    overview,
    jump,
    decide,
    generating,
    picking,
    finishPicking: (input?: OrganizationInput) => {
      setPicking(undefined);
      if (input) void send(input);
    },
    reviewMoves,
    runPlan,
    planFailure,
    conflict,
  };
}

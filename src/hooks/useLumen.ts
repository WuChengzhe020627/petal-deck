import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { AppConfig, CardRecord, MediaItem, PageRecord, SpaceRecord } from "@/types/workspace";
import type { SaveQueue } from "@/lib/saveQueue";
import {
  appendTurn,
  changeChat,
  listChats,
  loadChat,
  type Message,
  type Decision,
  type Session,
  type Scope,
  type Citation,
} from "@/lib/chat";
import {
  indexBatch,
  readAttachment,
  readMaterial,
  redact,
  retrieve,
  sourceCard,
  verifiedSources,
  type FileIssue,
  type Attachment,
} from "@/lib/knowledge";
import { buildRequest, streamAnswer, StreamError, type StreamIssue } from "@/lib/lumenStream";
import { makeStage } from "@/lib/staging";
import { isTauriRuntime } from "@/lib/platform";
import { useI18n } from "@/i18n";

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
  onResolve: (message: Message, apply: boolean) => Promise<Decision>;
}

type Issue = FileIssue | StreamIssue | "storage" | "invalidStage" | "missing" | "fileScope" | "needKey";

export function useLumen(ctx: LumenContext) {
  const { t } = useI18n();
  const { config, cards, pages, pageId, saves, vaultBusy, indexVersion } = ctx;
  const [sessions, setSessions] = useState<Session[]>([]);
  const [current, setCurrent] = useState<Session>();
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [scope, changeScope] = useState<Scope>("page");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [error, setError] = useState<Issue>();
  const [conflict, setConflict] = useState("");
  const [busy, setBusy] = useState(false);
  const [stream, setStream] = useState<string>();
  const [index, setIndex] = useState<"indexing" | "fallback">();
  const [preparingIndex, setPreparingIndex] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const latest = useRef(ctx);
  const locked = useRef(false);
  const key = config.openrouterApiKey.trim();
  const filter = scope === "page" ? pageId : null;
  const open = !config.aiPanelCollapsed;
  const [verified, setVerified] = useState<Set<Citation>>(new Set());

  useLayoutEffect(() => {
    const previous = latest.current.config;
    latest.current = ctx;
    if (
      vaultBusy ||
      previous.openrouterApiKey !== config.openrouterApiKey ||
      previous.semanticSearch !== config.semanticSearch ||
      previous.embeddingModel !== config.embeddingModel
    )
      controller.current?.abort();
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
    void verifiedSources(all)
      .then((hits) => {
        if (active) setVerified(new Set(hits));
      })
      .catch(() => {
        if (active) setVerified(new Set());
      });
    return () => {
      active = false;
    };
  }, [messages, indexVersion]);

  useEffect(() => {
    setIndex(undefined);
    if (
      !isTauriRuntime() ||
      !open ||
      !config.semanticSearch ||
      !config.embeddingModel ||
      !key ||
      vaultBusy ||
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
        while (!signal.aborted && (await indexBatch(config, filter, signal, started))) {
          // Continue until the selected scope has no pending chunks.
        }
        if (!signal.aborted) setIndex(undefined);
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
    busy,
    cards,
    saves,
  ]);

  function lock() {
    if (locked.current || latest.current.vaultBusy) return false;
    locked.current = true;
    setBusy(true);
    setError(undefined);
    return true;
  }
  function unlock() {
    locked.current = false;
    setBusy(false);
  }

  function reset(session?: Session, rows: Message[] = []) {
    setCurrent(session);
    setMessages(rows);
    setDraft("");
    setFiles([]);
    setError(undefined);
    setConflict("");
    changeScope(session?.scope === "global" ? "global" : "page");
  }

  async function select(session?: Session) {
    if (!lock()) return;
    try {
      reset(session, session ? await loadChat(session) : []);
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
      if (id === current?.id) {
        if (title) setCurrent({ ...current, title });
        else reset();
      }
      setSessions(await listChats());
    } catch {
      setError("storage");
    } finally {
      unlock();
    }
  }

  async function attach(input: (File | MediaItem)[], cardId?: string) {
    if (!input.length || !lock()) return;
    try {
      if (files.length + input.length > 4) {
        setError("fileCount");
        return;
      }
      for (const source of input) {
        const file = await readAttachment(source, cardId);
        setFiles((prev) => [...prev, file]);
      }
    } catch (e) {
      setError(e === "tooLarge" || e === "fileType" || e === "desktopOnly" ? e : "noText");
    } finally {
      unlock();
    }
  }

  async function send() {
    const query = redact(draft.trim(), key);
    const page = pages.find((p) => p.id === pageId);
    if (!page || !query || !lock()) return;
    if (!key) {
      setError("needKey");
      unlock();
      return;
    }
    const task = new AbortController();
    controller.current = task;
    const { signal } = task;
    // React card updates are immutable. This snapshot precedes both the save
    // barrier and the provider request. Never rebuild it from a late answer.
    const baseline = cards;
    const now = Date.now();
    const session: Session = {
      id: current?.id ?? crypto.randomUUID(),
      title: current?.title ?? query.replace(/\s+/g, " ").slice(0, 60),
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
      citations: { scope, pageId, sources: [], files: files.map((f) => redact(f.name, key)) },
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
        setStream(partial.slice(0, shown));
        frame = shown < partial.length ? requestAnimationFrame(tick) : 0;
      };
      frame = requestAnimationFrame(tick);
    };
    const persist = async (data: Partial<Message>, meta: Partial<Message["citations"]>) => {
      const reply: Message = {
        id: crypto.randomUUID(),
        sessionId: session.id,
        role: "assistant",
        content: "",
        stage: null,
        createdAt: Math.max(now + 1, Date.now()),
        citations: { scope, pageId, sources: [], ...meta },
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
    setMessages([...messages, user]);
    setStream("");
    setDraft("");
    try {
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
      failure = "noText";
      const materials = [];
      for (const file of files) materials.push(await readMaterial(file, query, signal));
      signal.throwIfAborted();
      failure = "storage";
      await saves.flush();
      signal.throwIfAborted();
      const {
        hits,
        fallback,
        partial: incomplete,
      } = await retrieve(query, filter, config, baseline, pages, signal, () => setPreparingIndex(true));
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
      );
      const { answer, operations } = await streamAnswer(request.body, key, signal, progress);
      signal.throwIfAborted();
      failure = "invalidStage";
      const stage = operations.length ? makeStage(operations, page.spaceId, pageId, baseline) : null;
      if (
        stage &&
        (stage.changes.some((c) => c.before && !request.allowed.has(c.before.id)) ||
          JSON.stringify(stage).includes(key))
      )
        throw new Error();
      const used = sources.filter((s) => answer.includes("[" + s.number + "]"));
      const citations = used.map((s) => ({
        ...s,
        content: redact(s.content, key).slice(0, 160),
      }));
      failure = "storage";
      await persist(
        { content: answer, stage },
        {
          sources: citations,
          fallback,
          partial: incomplete,
          empty: !incomplete && !fallback && !sources.length && !files.length,
        },
      );
      setFiles([]);
    } catch (e) {
      if (!mounted.current || latest.current.vaultBusy) return;
      if (signal.aborted && signal.reason === "stopped") {
        try {
          await persist({ content: partial }, { stopped: true });
        } catch {
          setError("storage");
        }
      } else if (!signal.aborted) {
        setError(e instanceof StreamError ? e.code : failure);
      }
    } finally {
      task.abort();
      if (!stored) {
        setMessages(messages);
        setDraft(query);
      }
      setPreparingIndex(false);
      cancelAnimationFrame(frame);
      controller.current = null;
      setStream(undefined);
      unlock();
    }
  }

  async function decide(message: Message, apply: boolean) {
    if (!lock()) return;
    try {
      const status = await ctx.onResolve(message, apply);
      if (status === "conflict") {
        setConflict(message.id);
        return;
      }
      setMessages((prev) =>
        prev.map((m) => (m === message && m.stage ? { ...m, stage: { ...m.stage, status } } : m)),
      );
      setConflict("");
    } catch {
      setError("storage");
    } finally {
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
    select,
    modify,
    messages,
    draft,
    setDraft,
    send,
    busy,
    stream,
    stop: () => controller.current?.abort("stopped"),
    scope,
    changeScope,
    verified,
    files,
    attach,
    remove: (i: number) => setFiles((prev) => prev.filter((_, n) => n !== i)),
    error: error && t(`lumen.${error}`),
    clear: () => setError(undefined),
    index: preparingIndex ? ("indexing" as const) : index,
    jump,
    decide,
    conflict,
  };
}

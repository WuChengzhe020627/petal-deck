import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "./platform";
import { readLocalSnapshot, writeLocalSnapshot } from "./storage";
import { mergeStage, stageMatches, validStage, type Stage } from "./staging";

export type Scope = "page" | "global";
export interface Session {
  id: string;
  title: string;
  scope: Scope;
  spaceId: string;
  pageId: string;
  createdAt: number;
  updatedAt: number;
}

export interface Hit {
  id: string;
  spaceId: string;
  pageId: string;
  cardId: string;
  assetId: string | null;
  content: string;
}

export interface Citation extends Hit {
  number: number;
  revision: number;
}

export interface Message {
  id: string;
  sessionId: string;
  role: "user" | "assistant";
  content: string;
  citations: {
    sources: Citation[];
    scope: Scope;
    pageId: string;
    files?: string[];
    stopped?: boolean;
    empty?: boolean;
    fallback?: boolean;
    partial?: boolean;
  };
  stage: Stage | null;
  createdAt: number;
}
export interface ChatHistory {
  sessions: Session[];
  messages: Message[];
}

function history() {
  const snap = readLocalSnapshot();
  const chat = snap.chat ?? { sessions: [], messages: [] };
  return { snap, chat };
}

export async function listChats() {
  return isTauriRuntime() ? invoke<Session[]>("chat_sessions") : history().chat.sessions;
}

function citation(c: Citation) {
  return (
    c &&
    [c.id, c.spaceId, c.pageId, c.cardId, c.content].every((v) => typeof v === "string") &&
    c.content.length <= 160 &&
    (c.assetId === null || typeof c.assetId === "string") &&
    Number.isSafeInteger(c.number) &&
    c.number >= 1 &&
    c.number <= 8
  );
}

export async function loadChat(session: Session) {
  const rows = isTauriRuntime()
    ? await invoke<Message[]>("chat_messages", { sessionId: session.id })
    : history().chat.messages.filter((m) => m.sessionId === session.id);
  // Backups can contain legacy or malformed metadata. Never promote a stored
  // role to a system instruction or treat unvalidated JSON as a ready plan.
  return rows
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m): Message => {
      const meta = m.citations;
      return {
        ...m,
        citations: {
          scope: meta?.scope === "global" ? "global" : "page",
          pageId: typeof meta?.pageId === "string" ? meta.pageId : session.pageId,
          // Earlier builds also stored uncited retrieval candidates.
          sources:
            m.role === "assistant" && Array.isArray(meta?.sources)
              ? meta.sources
                  .slice(0, 8)
                  .filter((s) => citation(s) && m.content.includes("[" + s.number + "]"))
              : [],
          files: Array.isArray(meta?.files) ? meta.files.filter((f) => typeof f === "string") : [],
          stopped: meta?.stopped === true,
          empty: meta?.empty === true,
          fallback: meta?.fallback === true,
          partial: meta?.partial === true,
        },
        stage: m.role === "assistant" && validStage(m.stage) ? m.stage : null,
      };
    });
}

export async function appendTurn(session: Session, user: Message, reply: Message, create: boolean) {
  if (isTauriRuntime()) return invoke<void>("append_turn", { session, user, reply, create });
  const { snap, chat } = history();
  const existing = chat.sessions.find((s) => s.id === session.id);
  if (create === Boolean(existing) || (existing && existing.createdAt !== session.createdAt))
    throw new Error();
  if (user.id === reply.id || chat.messages.some((m) => m.id === user.id || m.id === reply.id))
    throw new Error();
  const updated = existing ? { ...session, title: existing.title } : session;
  chat.sessions = [updated, ...chat.sessions.filter((s) => s.id !== session.id)];
  chat.messages.push(user, reply);
  writeLocalSnapshot({ ...snap, chat });
}

export async function changeChat(sessionId: string, title?: string) {
  if (isTauriRuntime()) return invoke<void>(title ? "rename_chat" : "delete_chat", { sessionId, title });
  const { snap, chat } = history();
  if (title) {
    const row = chat.sessions.find((s) => s.id === sessionId);
    if (!row) throw new Error();
    row.title = title;
  } else {
    chat.sessions = chat.sessions.filter((s) => s.id !== sessionId);
    chat.messages = chat.messages.filter((m) => m.sessionId !== sessionId);
  }
  writeLocalSnapshot({ ...snap, chat });
}

export type Decision = "applied" | "discarded" | "conflict";

export async function resolveStage(messageId: string, expected: Stage, apply: boolean): Promise<Decision> {
  if (isTauriRuntime()) return invoke("resolve_stage", { messageId, expected, apply });
  const { snap, chat } = history();
  const stage = chat.messages.find((m) => m.id === messageId && m.role === "assistant")?.stage;
  if (!validStage(stage)) return "conflict";
  if (JSON.stringify(stage) !== JSON.stringify({ ...expected, status: stage.status })) return "conflict";
  if (stage.status !== "pending") return stage.status;
  if (
    apply &&
    (!snap.pages.some((p) => p.id === stage.pageId && p.spaceId === stage.spaceId) ||
      !stageMatches(stage, snap.cards))
  )
    return "conflict";
  if (apply) snap.cards = mergeStage(stage, snap.cards);
  stage.status = apply ? "applied" : "discarded";
  // A single localStorage replacement covers decisions and cards in preview.
  writeLocalSnapshot({ ...snap, chat });
  return stage.status;
}

import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "./platform";
import { readLocalSnapshot, writeLocalSnapshot } from "./storage";
import { deletionCount, mergeStage, stageMatches, validStage, type Stage } from "./staging";
import { webSource, type WebSource } from "./lumenWeb";
import { markdownBlocks } from "./markdown";
import { appendWorkspace, canRevisePlan, planConflict, validWorkspacePlan, type WorkspacePlan } from "./workspacePlan";
import { sameDestination } from "./planFolders";
import {
  canReviewOrganization, movePages, organizationIssues, validOrganization,
  type Organization, type OrganizationAction,
} from "./pageOrganization";
import type { PageRecord, SpaceRecord } from "@/types/workspace";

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
  contentVersion?: string;
}

export interface Message {
  id: string;
  sessionId: string;
  role: "user" | "assistant";
  /** Restored without a reliable scope. Visible locally, excluded from prompts. */
  displayOnly?: boolean;
  content: string;
  citations: {
    sources: Citation[];
    web?: WebSource[];
    searched?: boolean;
    scope: Scope;
    pageId: string;
    files?: string[];
    stopped?: boolean;
    empty?: boolean;
    fallback?: boolean;
    partial?: boolean;
    organization?: boolean;
  };
  stage: Stage | WorkspacePlan | Organization | null;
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
    Number.isSafeInteger(c.revision) &&
    (c.contentVersion === undefined || typeof c.contentVersion === "string" && /^[0-9a-f]{64}$/.test(c.contentVersion)) &&
    (c.assetId === null || typeof c.assetId === "string") &&
    Number.isSafeInteger(c.number) &&
    c.number >= 1 &&
    c.number <= 8
  );
}

// Keep code samples, array subscripts and Markdown link text literal. Use the
// same markers for storing, restoring and rendering both kinds of evidence.
export function citationParts(text: string) {
  const parts: (string | { id: string })[] = [];
  let code = "";
  let offset = 0;
  for (const match of text.matchAll(/`{1,3}|\[(W[1-4]|[1-8])\]/g)) {
    const [token, id] = match;
    if (!id) {
      if (!code || token === code) code = code ? "" : token;
      continue;
    }
    if (code || /[a-zA-Z0-9_$]/.test(text[match.index - 1] ?? "") || text[match.index + token.length] === "(")
      continue;
    parts.push(text.slice(offset, match.index), { id });
    offset = match.index + token.length;
  }
  parts.push(text.slice(offset));
  return parts;
}

export function citedIds(text: string) {
  const ids = new Set<string>();
  // Match the same text nodes as the transcript. Numbers inside formulas or
  // code should never store a source excerpt or authorize a citation link.
  if (/\[(?:W[1-4]|[1-8])\]/.test(text)) {
    markdownBlocks(text, undefined, (node) => {
      for (const part of citationParts(node)) if (typeof part !== "string") ids.add(part.id);
    });
  }
  return ids;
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
      const ids = m.role === "assistant" && !meta?.stopped ? citedIds(m.content) : new Set<string>();
      const web = Array.isArray(meta?.web)
        ? meta.web
            .slice(0, 4)
            .map(webSource)
            .filter((s): s is WebSource => !!s && ids.has("W" + s.number))
        : [];
      return {
        ...m,
        // The session remembers the *latest* page. It cannot establish where
        // a legacy turn came from, even if both messages lack metadata.
        displayOnly: (meta?.scope !== "global" && meta?.scope !== "page") ||
          typeof meta.pageId !== "string" || !meta.pageId.trim(),
        citations: {
          scope: meta?.scope === "global" ? "global" : "page",
          pageId: typeof meta?.pageId === "string" ? meta.pageId : session.pageId,
          // Earlier builds also stored uncited retrieval candidates.
          sources:
            m.role === "assistant" && Array.isArray(meta?.sources)
              ? meta.sources.slice(0, 8).filter((s) => citation(s) && ids.has(String(s.number)))
              : [],
          web: web.filter((s, i) => web.findIndex((w) => w.number === s.number || w.url === s.url) === i),
          searched: meta?.searched === true,
          files: Array.isArray(meta?.files) ? meta.files.filter((f) => typeof f === "string") : [],
          stopped: meta?.stopped === true,
          empty: meta?.empty === true,
          fallback: meta?.fallback === true,
          partial: meta?.partial === true,
          organization: meta?.organization === true,
        },
        stage: m.role === "assistant" && !meta?.stopped && (validStage(m.stage) || validWorkspacePlan(m.stage) || validOrganization(m.stage))
          ? m.stage : null,
      };
    });
}

export async function appendTurn(session: Session, user: Message, reply: Message, create: boolean) {
  const stage = reply.stage;
  if (stage && "kind" in stage) {
    if (stage.status !== "pending" || reply.citations.stopped) throw new Error();
    if (stage.kind === "organization") {
      if (!validOrganization(stage) || stage.target.id !== session.spaceId ||
          stage.pages.some(p => p.existingFolder || p.move !== !!p.path.length)) throw new Error();
    } else if (!validWorkspacePlan(stage) || stage.attempts || (!stage.target.fresh && stage.target.id !== session.spaceId) ||
        stage.pages.some(p => p.existingFolder)) throw new Error();
  }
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

export type OrganizationResult = Decision | "saved";
interface OrganizationDecision {
  status: OrganizationResult;
  navigation?: { spaces: SpaceRecord[]; pages: PageRecord[] };
}

export async function decideOrganization(messageId: string, expected: Organization, next: Organization,
  action: OrganizationAction): Promise<OrganizationDecision> {
  const conflict = { status: "conflict" } as const;
  if (!validOrganization(expected) || !canReviewOrganization(expected, next) ||
      !["apply", "save", "discard"].includes(action) ||
      (action === "discard" && JSON.stringify(expected) !== JSON.stringify(next))) return conflict;
  if (isTauriRuntime()) return invoke("decide_organization", { messageId, expected, next, action });
  const { snap, chat } = history();
  const message = chat.messages.find(m => m.id === messageId && m.role === "assistant");
  const stored = message?.stage;
  if (!message || !validOrganization(stored)) return conflict;
  if (stored.status !== "pending") {
    if (JSON.stringify(stored) !== JSON.stringify({ ...next, status: stored.status })) return conflict;
    return { status: stored.status, navigation: stored.status === "applied" ? snap : undefined };
  }
  if (JSON.stringify(stored) !== JSON.stringify(expected)) return conflict;
  const navigation = action === "apply" ? movePages(next, snap) : undefined;
  if (action === "apply" && !navigation) return conflict;
  if (action === "save") {
    const { space, issues } = organizationIssues(next, snap);
    if (!space || issues.size) return conflict;
  }
  const status = action === "apply" ? "applied" : action === "discard" ? "discarded" : "saved";
  message.stage = { ...next, status: status === "saved" ? "pending" : status };
  writeLocalSnapshot({ ...snap, ...navigation, chat });
  return { status, navigation };
}

export async function reviseWorkspacePlan(messageId: string, expected: WorkspacePlan, next: WorkspacePlan) {
  if (!canRevisePlan(expected, next)) return "conflict";
  if (isTauriRuntime()) return invoke<"saved" | "conflict">("revise_workspace_plan", { messageId, expected, next });
  const { snap, chat } = history();
  const message = chat.messages.find(m => m.id === messageId && m.role === "assistant");
  if (!message || JSON.stringify(message.stage) !== JSON.stringify(expected)) return "conflict";
  const selecting = next.pages.some(p => !expected.pages.some(prior =>
    prior.id === p.id && prior.title === p.title && sameDestination(prior, p)));
  if ((selecting || next.attempts > expected.attempts) && planConflict(next, snap)) return "conflict";
  message.stage = next;
  writeLocalSnapshot({ ...snap, chat });
  return "saved";
}

export async function resolveWorkspacePlan(messageId: string, expected: WorkspacePlan, apply: boolean): Promise<Decision> {
  if (isTauriRuntime()) return invoke("resolve_workspace_plan", { messageId, expected, apply });
  const { snap, chat } = history();
  const stage = chat.messages.find(m => m.id === messageId && m.role === "assistant")?.stage;
  if (!validWorkspacePlan(stage) || JSON.stringify(stage) !== JSON.stringify({ ...expected, status: stage.status }))
    return "conflict";
  if (stage.status !== "pending") return stage.status;
  const added = apply ? appendWorkspace(stage, snap) : {};
  if (!added) return "conflict";
  stage.status = apply ? "applied" : "discarded";
  writeLocalSnapshot({ ...snap, ...added, chat });
  return stage.status;
}

export async function resolveStage(
  messageId: string, expected: Stage, apply: boolean, confirmedDeletions = 0,
): Promise<Decision | "alreadyApplied"> {
  if (isTauriRuntime()) return invoke("resolve_stage", { messageId, expected, apply, confirmedDeletions });
  const { snap, chat } = history();
  const stage = chat.messages.find((m) => m.id === messageId && m.role === "assistant")?.stage;
  if (!validStage(stage)) return "conflict";
  if (JSON.stringify(stage) !== JSON.stringify({ ...expected, status: stage.status })) return "conflict";
  if (stage.status === "applied") return "alreadyApplied";
  if (stage.status === "discarded") return stage.status;
  if (
    apply &&
    (confirmedDeletions !== deletionCount(stage) ||
      !snap.pages.some((p) => p.id === stage.pageId && p.spaceId === stage.spaceId) ||
      !stageMatches(stage, snap.cards))
  )
    return "conflict";
  if (apply) snap.cards = mergeStage(stage, snap.cards);
  stage.status = apply ? "applied" : "discarded";
  // A single localStorage replacement covers decisions and cards in preview.
  writeLocalSnapshot({ ...snap, chat });
  return stage.status;
}

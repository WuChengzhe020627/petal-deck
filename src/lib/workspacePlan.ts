import type { CardRecord, FolderRecord, PageRecord, SpaceRecord } from "@/types/workspace";
import { validStage } from "./staging";
import {
  availableLevels, pageLocationKey, placementIndex, placementIssues, validFolderPart, validTrail, type FolderTrail,
} from "./planFolders";

export interface PlanPage {
  id: string;
  title: string;
  path: string[];
  // User choice only. The new path is relative to the selected branch,
  // or to the Space root when no existing folder was selected.
  existingFolder?: FolderTrail;
  count: number;
  brief: string;
  cards?: CardRecord[];
}

export interface WorkspacePlan {
  kind: "workspace";
  status: "pending" | "applied" | "discarded";
  target: { fresh: boolean; id: string; name: string; createdAt: number };
  model: string;
  pages: PlanPage[];
  attempts: number;
  spentMicros: number;
  reservedMicros?: number;
  unpriced: boolean;
  limitMicros: number;
}

export type PlanAction = "save" | "generate" | "apply" | "discard";
export const maxAttempts = 16;
export const pageTokens = (count: number) => 800 + 640 * count;

export const planningInstructions = `For an explicit request to build a Space or create pages/folders, use this alternative instead of card operations.
Return one operation only, with no IDs, costs, raw card data or existing page references:
{"op":"plan_workspace","destination":"new","name":"Space name","pages":[{"title":"Overview","path":["Folder","Subfolder"],"count":2,"brief":"Two concrete facts, desired cards and layout in the user's language"}]}.
Use "new" only for a new Space. Use "current" for additions to the current Space (name ignored). Only create new folders and new pages. A path is an array of new folder names or [] for top level. Reuse identical paths. No slash in folder names. Up to 4 levels. Distinct page titles per path. Trim names and titles to 80 characters.
For an existing parent use "current". Suggest only NEW subfolders relative to that parent in path, or [] to add pages directly. Ask the user to choose the parent in Review plan and reuse the proposed path if needed. Never name existing folders in path or try to select one yourself.
Plan 1-8 pages, 1-6 cards each, 24 cards total or fewer. Default to a small set. Each brief must stand alone, at most 1200 characters. Include specific evidence, facts, original URLs supplied by the user if appropriate, and the desired composition. Only its brief, topic and relevant cited snippets will be available in the next step.
Cite evidence used in the answer. Do not propose a plan when asked only for advice or ideas. Do not promise changes, background research, or a price. No changes until reviewed.`;

const uuid = (value: unknown): value is string => typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
const integer = (value: unknown, max = Number.MAX_SAFE_INTEGER): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= max;
const plain = (v: unknown, max: number): v is string =>
  typeof v === "string" && !!v.trim() && !v.includes("\0") && v.length <= max * 2 && [...v].length <= max;
const label = (v: unknown): v is string =>
  plain(v, 80) && v === v.trim() && !/[\p{Cc}\u2028\u2029]/u.test(v);

function fields(value: unknown, keys: string[]): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).every(k => keys.includes(k));
}

export function validWorkspacePlan(input: unknown): input is WorkspacePlan {
  if (!fields(input, ["kind", "status", "target", "pages", "model", "attempts", "spentMicros",
    "reservedMicros", "unpriced", "limitMicros"])) return false;
  const { target, pages, status, model, attempts } = input;
  if (input.kind !== "workspace" || !["pending", "applied", "discarded"].some(s => s === status) ||
      !fields(target, ["id", "name", "fresh", "createdAt"]) || typeof target.fresh !== "boolean" ||
      !(target.fresh ? uuid(target.id) : plain(target.id, 200)) || (target.fresh ? !label(target.name) : !plain(target.name, Number.MAX_SAFE_INTEGER)) || !integer(target.createdAt) ||
      !plain(model, 200) || /:online(?=:|$)|\s/i.test(model) ||
      typeof input.unpriced !== "boolean" || !integer(input.limitMicros, 100_000_000) ||
      !integer(attempts, maxAttempts) || !integer(input.spentMicros) ||
      (input.reservedMicros !== undefined && !integer(input.reservedMicros)) ||
      !Array.isArray(pages) || !pages.length || pages.length > 8) return false;

  const ids = new Set([target.id]);
  const names = new Set<string>();
  let total = 0;
  let complete = 0;
  for (const page of pages) {
    if (!fields(page, ["title", "id", "brief", "count", "path", "existingFolder", "cards"]) ||
        !uuid(page.id) || ids.has(page.id) || !label(page.title) ||
        !plain(page.brief, 1200) || !integer(page.count, 6) || !page.count ||
        !Array.isArray(page.path)) return false;
    const { existingFolder } = page;
    if (existingFolder !== undefined && (target.fresh || !validTrail(existingFolder))) return false;
    if (page.path.length > availableLevels(existingFolder) || !page.path.every(validFolderPart)) return false;
    const name = pageLocationKey({ existingFolder, path: page.path, title: page.title });
    if (names.has(name)) return false;
    names.add(name);
    ids.add(page.id);
    total += page.count;
    if (page.cards !== undefined) {
      if (pages[complete++] !== page || !Array.isArray(page.cards) || page.cards.length !== page.count ||
          !validStage({ status: "pending", spaceId: target.id, pageId: page.id,
            changes: page.cards.map(after => ({ before: null, after })) })) return false;
      for (const card of page.cards) {
        if (!uuid(card.id) || ids.has(card.id) || card.tint !== "white" ||
            !integer(card.createdAt) || !integer(card.updatedAt)) return false;
        ids.add(card.id);
      }
    }
  }
  return total <= 24 && attempts >= complete &&
    (input.reservedMicros === undefined || (attempts > complete && complete < pages.length)) &&
    (status !== "applied" || complete === pages.length);
}

// Do not let an edit, a restored draft, or a concurrent generation reset
// the request counter or substitute a page the reader already reviewed.
export function canRevisePlan(old: WorkspacePlan, next: WorkspacePlan) {
  if (old.status !== "pending" || next.status !== "pending" || !validWorkspacePlan(next) ||
      old.target.id !== next.target.id || old.target.fresh !== next.target.fresh ||
      old.target.createdAt !== next.target.createdAt || (!old.target.fresh && old.target.name !== next.target.name) ||
      old.model !== next.model || next.spentMicros < old.spentMicros ||
      next.attempts < old.attempts || next.attempts > old.attempts + 1) return false;
  if (next.attempts > old.attempts &&
      (next.spentMicros < old.spentMicros + (old.reservedMicros ?? 0) ||
        (next.limitMicros && next.reservedMicros !== undefined && next.spentMicros + next.reservedMicros > next.limitMicros)))
    return false;
  const completed = old.pages.filter(p => p.cards).length;
  if (old.attempts) {
    if (next.pages.length < completed) return false;
    let i = 0;
    for (const [index, page] of next.pages.entries()) {
      // The generated prefix stays intact. The remaining list may only shrink.
      if (index < completed) {
        const before = old.pages[index];
        if (before.id !== page.id || before.count !== page.count || before.brief !== page.brief ||
            JSON.stringify(before.cards) !== JSON.stringify(page.cards)) return false;
      }
      while (i < old.pages.length && old.pages[i].id !== page.id) i++;
      if (i++ === old.pages.length) return false;
    }
  }
  if (next.attempts > old.attempts && old.attempts + next.pages.length - completed > maxAttempts) return false;
  return next.pages.filter(p => p.cards).length <= completed + 1;
}

export function dropPlanPage(plan: WorkspacePlan, index: number): WorkspacePlan {
  if (plan.status !== "pending" || !plan.pages[index] || plan.pages[index].cards || plan.pages.length === 1)
    return plan;
  const result = { ...plan, pages: plan.pages.filter((_, i) => i !== index) };
  // An interrupted request may still be billed. Keep its reservation when
  // removing the unfinished tail and reviewing just the completed pages.
  if (result.reservedMicros !== undefined && result.pages.every(p => p.cards)) {
    result.spentMicros += result.reservedMicros;
    delete result.reservedMicros;
  }
  return result;
}

// A model may suggest names and briefs only. IDs, ownership, spending
// controls and even the choice of the existing Space come from this client.
export function planFromResponse(operations: unknown[], space: SpaceRecord, model: string): WorkspacePlan | null {
  const op = operations[0];
  if ((op as { op?: unknown } | null)?.op !== "plan_workspace") return null;
  if (!fields(op, ["op", "name", "destination", "pages"])) throw new Error();
  if (operations.length !== 1 || !Array.isArray(op.pages) || op.pages.length > 8 ||
      (op.destination !== "new" && op.destination !== "current")) throw new Error();
  const fresh = op.destination === "new";
  const result = {
    kind: "workspace", model, status: "pending",
    target: fresh
      ? { fresh, id: crypto.randomUUID(), name: op.name, createdAt: Date.now() }
      : { fresh, id: space.id, name: space.name, createdAt: space.createdAt },
    pages: op.pages.map(page => {
      if (!fields(page, ["title", "path", "count", "brief"])) throw new Error();
      return { ...page, id: crypto.randomUUID() };
    }),
    attempts: 0, spentMicros: 0, unpriced: false, limitMicros: 200_000,
  };
  if (!validWorkspacePlan(result)) throw new Error();
  return result;
}

type Workspace = { spaces: SpaceRecord[]; pages: PageRecord[]; cards: CardRecord[] };
export function planConflict(plan: WorkspacePlan, workspace: Workspace) {
  const { target } = plan;
  const original = workspace.spaces.find(s => s.id === target.id);
  if (target.fresh) {
    if (original) return "planChanged";
    if (workspace.spaces.some(s => s.name.trim() === target.name)) return "planDuplicate";
  } else {
    if (!original || original.createdAt !== target.createdAt || original.name !== target.name) return "planChanged";
    const issues = placementIssues(plan, placementIndex(original, workspace.pages));
    if (issues.size) return [...issues.values()].includes("planFolderChanged") ? "planFolderChanged" : "planDuplicate";
  }
  const pageIds = new Set(plan.pages.map(p => p.id));
  const cardIds = new Set(plan.pages.flatMap(p => p.cards?.map(c => c.id) ?? []));
  if (workspace.pages.some(p => pageIds.has(p.id)) || workspace.cards.some(c => cardIds.has(c.id))) return "planChanged";
}

// Mirror SQLite's append-only writes for the browser and for React's live
// snapshot. Never restore a copy of the workspace captured before generation.
export function appendWorkspace(plan: WorkspacePlan, workspace: Workspace): Workspace | undefined {
  if (plan.status !== "pending" || !validWorkspacePlan(plan) ||
      plan.pages.some(p => !p.cards) || planConflict(plan, workspace)) return;
  const { target } = plan;
  const original = workspace.spaces.find(s => s.id === target.id);
  const folders: FolderRecord[] = [...(original?.folders ?? [])];
  const paths = new Map<string, string>();
  const existing = new Set(folders.map(f => f.id));
  const pages = [...workspace.pages];
  const cards = [...workspace.cards];
  let orderIndex = pages.reduce((n, p) => p.spaceId === target.id ? Math.max(n, p.orderIndex + 1) : n, 0);
  for (const page of plan.pages) {
    let parentId = page.existingFolder?.at(-1)?.id;
    for (const [level, name] of page.path.entries()) {
      // Share a planned child only within the same parent, including a
      // newly allocated one. No display name is ever used to bind old data.
      const key = JSON.stringify([parentId, name]);
      let folderId = paths.get(key);
      if (!folderId) {
        folderId = page.id + "-f" + level;
        if (existing.has(folderId)) return;
        folders.push({ id: folderId, name, parentId });
        paths.set(key, folderId);
      }
      parentId = folderId;
    }
    const createdAt = page.cards![0].createdAt;
    pages.push({ id: page.id, spaceId: target.id, folderId: parentId, title: page.title, icon: "file-text",
      orderIndex: orderIndex++, createdAt, updatedAt: createdAt });
    cards.push(...page.cards!);
  }
  const spaces = original
    ? paths.size ? workspace.spaces.map(s => s.id === original.id ? { ...s, folders } : s) : workspace.spaces
    : workspace.spaces.concat({
        id: target.id, name: target.name, icon: "layers", accent: "rose", folders,
        orderIndex: workspace.spaces.reduce((n, s) => Math.max(n, s.orderIndex + 1), 0),
        createdAt: target.createdAt, updatedAt: target.createdAt,
      });
  return { spaces, pages, cards };
}

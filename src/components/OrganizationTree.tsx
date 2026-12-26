import { useMemo, type ReactNode } from "react";
import { AnimatePresence, motion, useIsPresent } from "framer-motion";
import { ChevronRight, CircleAlert, FileText, FolderOpen, FolderPlus } from "lucide-react";
import { useI18n } from "@/i18n";
import { surfaceTransition } from "@/lib/motion";
import type { MoveIssue, PageMove } from "@/lib/pageOrganization";
import type { PageRecord } from "@/types/workspace";
import { locationName, type folderChoices } from "./PlanLocation";

type Choices = ReturnType<typeof folderChoices>;
interface Branch {
  key: string;
  name: string;
  saved: boolean;
  branches: Map<string, Branch>;
  leaves: PageMove[];
  count: number;
}

function branch(key: string, name: string, saved: boolean): Branch {
  return { key, name, saved, branches: new Map(), leaves: [], count: 0 };
}

// Existing parents use their full, disambiguated local breadcrumb. Only
// new edges are grouped by name, under their respective parent identity.
function tree(moves: PageMove[], pages: PageRecord[], choices: Choices) {
  const root = branch("", "", true);
  const rank = new Map(pages.map(p => [p.id, p.orderIndex]));
  for (const page of moves) {
    if (!page.move) continue;
    const parent = page.existingFolder?.at(-1)?.id;
    let folder = root;
    if (parent) {
      const key = "saved:" + parent;
      if (!root.branches.has(key)) root.branches.set(key, branch(key, locationName({
        existingFolder: page.existingFolder, path: [],
      }, choices, ""), true));
      folder = root.branches.get(key)!;
      folder.count++;
    }
    for (let depth = 0; depth < page.path.length; depth++) {
      const key = "new:" + JSON.stringify([parent, ...page.path.slice(0, depth + 1)]);
      if (!folder.branches.has(key)) folder.branches.set(key, branch(key, page.path[depth], false));
      folder = folder.branches.get(key)!;
      folder.count++;
    }
    folder.leaves.push(page);
  }
  const rows: { key: string; depth: number; folder?: Branch; page?: PageMove }[] = [];
  function visit(node: Branch, depth: number) {
    for (const child of node.branches.values()) {
      rows.push({ key: child.key, depth, folder: child });
      visit(child, depth + 1);
    }
    node.leaves.sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
    for (const page of node.leaves) rows.push({ key: "page:" + page.id, depth, page });
  }
  visit(root, 0);
  return rows;
}

function TreeRow({ children, depth }: { children: ReactNode; depth: number }) {
  const present = useIsPresent();
  return (
    <div inert={!present} aria-hidden={!present} style={{ paddingInlineStart: 16 * depth }}>
      {children}
    </div>
  );
}

export function OrganizationTree({ moves, pages, choices, captions, issues, reduced, onSelect }: {
  moves: PageMove[];
  pages: PageRecord[];
  choices: Choices;
  captions: Map<string, string>;
  issues?: Map<string, MoveIssue>;
  reduced: boolean;
  onSelect: (id: string) => void;
}) {
  const { t } = useI18n();
  const rows = useMemo(() => tree(moves, pages, choices), [moves, pages, choices]);
  const duration = reduced ? 0 : 0.16;
  return (
    <div className="plan-editor">
      <h3 className="org-heading font-display">{t("organize.structure")}</h3>
      <p className="org-detail mt-1">{t("organize.structureHint")}</p>
      {captions.size > 0 && <p className="org-detail petal-fade-in">{t("organize.duplicates")}</p>}
      <ul className="org-tree">
        <AnimatePresence initial={false}>
          {rows.map(({ key, depth, folder, page }) => {
            const Icon = folder?.saved ? FolderOpen : FolderPlus;
            const title = (page && (captions.get(page.id) || page.title)) || t("canvas.untitledPage");
            return (
              <motion.li key={key}
                initial={reduced ? false : { opacity: 0, height: 0, y: 5 }}
                animate={{ opacity: 1, height: "auto", y: 0, pointerEvents: "auto" }}
                exit={{ height: 0, opacity: 0, pointerEvents: "none" }}
                transition={reduced ? { duration: 0 } : { ...surfaceTransition, opacity: { duration } }}>
                <TreeRow depth={depth}>
                  {folder && (
                    <div className="org-folder">
                      <Icon className="size-4 shrink-0 text-(--accent)" strokeWidth={1.5} />
                      <span className="font-medium">{folder.name}</span>
                      <span className="org-tag">{t(folder.saved ? "organize.existing" : "organize.new")}</span>
                      <span className="org-detail ml-auto tabular-nums">{folder.count}</span>
                    </div>
                  )}
                  {page && (
                    <button type="button" className="org-leaf" aria-label={t("organize.edit", { title })}
                      onClick={() => onSelect(page.id)}>
                      <FileText className="size-3.5 shrink-0" strokeWidth={1.5} />
                      <span className="flex-1">{title}</span>
                      {issues?.has(page.id) && <CircleAlert strokeWidth={1.5} className="size-3.5 shrink-0 text-(--danger)" />}
                      <ChevronRight className="size-3.5 shrink-0 text-(--ink-muted)" strokeWidth={1.5} />
                    </button>
                  )}
                </TreeRow>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ul>
      {!rows.length && <p className="org-empty petal-fade-in">{t("organize.none")}</p>}
    </div>
  );
}

import { ArrowDown, ArrowUp, Folder, Minus, Plus, Trash2, type LucideIcon } from "lucide-react";
import { useI18n } from "@/i18n";
import { dropPlanPage, type PlanPage, type WorkspacePlan } from "@/lib/workspacePlan";
import { PetalTooltip } from "./ui/PetalTooltip";

export function PlanIcon({ label, icon: Icon, disabled, onClick }: {
  label: string;
  icon: LucideIcon;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <PetalTooltip label={label}>
      <button type="button" aria-label={label} disabled={disabled} className="plan-icon" onClick={onClick}>
        <Icon strokeWidth={1.5} className="size-3.5" />
      </button>
    </PetalTooltip>
  );
}

export function PlanEditor({ draft, page, total, onChange, select, locked }: {
  draft: WorkspacePlan;
  page: PlanPage;
  total: number;
  onChange: (next: WorkspacePlan) => void;
  select: (pageId: string) => void;
  locked: boolean;
}) {
  const { t } = useI18n();
  const { pages } = draft;
  const index = pages.indexOf(page);

  function patch(changes: Partial<PlanPage>) {
    onChange({ ...draft, pages: pages.map(p => p.id === page.id ? { ...p, ...changes } : p) });
  }

  function move(delta: number) {
    const next = [...pages];
    next.splice(index, 1);
    next.splice(index + delta, 0, page);
    onChange({ ...draft, pages: next });
  }

  function remove() {
    if (page.cards || pages.length < 2) return;
    const next = dropPlanPage(draft, index);
    select((next.pages[index] ?? next.pages.at(-1)!).id);
    onChange(next);
  }

  return (
    <fieldset className="plan-editor" disabled={locked}>
      <div className="flex items-center justify-between gap-3">
        <span className="text-(--ink-secondary)">{t("sidebar.pageTitlePlaceholder")}</span>
        {!page.cards && (
          <div className="flex items-center">
            {!draft.attempts && <>
              <PlanIcon label={t("sidebar.moveUp")} icon={ArrowUp} disabled={index === 0} onClick={() => move(-1)} />
              <PlanIcon label={t("sidebar.moveDown")} icon={ArrowDown} disabled={index === pages.length - 1} onClick={() => move(1)} />
            </>}
            <PlanIcon label={t("plan.remove")} icon={Trash2} disabled={pages.length === 1} onClick={remove} />
          </div>
        )}
      </div>
      <div className="petal-name-line">
        <input type="text" aria-label={t("sidebar.pageTitlePlaceholder")} value={page.title}
          className="font-display text-[24px] text-(--ink-primary) font-medium"
          placeholder={t("canvas.untitledPage")} onChange={e => patch({ title: e.target.value })} />
      </div>
      <label className="block mt-4">
        <span className="block mb-1.5 text-(--ink-secondary)">{t("plan.path")}</span>
        <span className="plan-input petal-field flex items-center gap-2 px-3 py-2">
          <Folder className="size-4 shrink-0 text-(--accent)" strokeWidth={1.5} />
          <input type="text" aria-label={t("plan.path")} value={page.path.join("/")} placeholder={t("sidebar.root")}
            onChange={e => patch({ path: e.target.value ? e.target.value.split("/") : [] })} />
        </span>
        <span className="block mt-1.5 text-(--ink-muted) text-[11.5px]">{t("plan.pathHint")}</span>
      </label>
      <label className="block mt-4">
        <span className="block mb-1.5 text-(--ink-secondary)">{t("plan.brief")}</span>
        <textarea className="plan-input petal-field w-full block petal-scroll px-3 py-2 resize-none leading-relaxed"
          rows={4} aria-label={t("plan.brief")} value={page.brief}
          readOnly={!!page.cards} onChange={e => patch({ brief: e.target.value })} />
      </label>
      <div className="flex items-center justify-between gap-2 mt-4">
        <span className="text-(--ink-secondary)">{t("plan.count")}</span>
        <div className="flex items-center bg-(--card-tint-rose) rounded-[11px] p-0.5">
          <PlanIcon icon={Minus} label={t("plan.fewer")} disabled={!!page.cards || page.count <= 1}
            onClick={() => patch({ count: page.count - 1 })} />
          <span key={page.count} className="w-6 text-center font-medium tabular-nums petal-fade-in">{page.count}</span>
          <PlanIcon icon={Plus} label={t("plan.more")} disabled={!!page.cards || page.count >= 6 || total >= 24}
            onClick={() => patch({ count: page.count + 1 })} />
        </div>
      </div>
    </fieldset>
  );
}

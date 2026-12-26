import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { AnimatePresence } from "framer-motion";
import { Check, ChevronDown, Folder, FolderOpen, FolderPlus, Layers, Search } from "lucide-react";
import { useDismissMenu } from "@/hooks/useDismissMenu";
import { useI18n } from "@/i18n";
import { observeSize } from "@/lib/observeSize";
import { sameTrail, type FolderTrail } from "@/lib/planFolders";
import type { PlanPage, WorkspacePlan } from "@/lib/workspacePlan";
import type { FolderRecord } from "@/types/workspace";
import { orderedTree } from "./pageOrder";
import { FilterOption, revealOption } from "./ui/FilterOption";
import { SettingsDrawer } from "./ui/SettingsDrawer";
import { PetalTooltip } from "./ui/PetalTooltip";

interface Choice {
  label: string;
  trail: FolderTrail;
}

const trailName = (trail: FolderTrail) => trail.map(f => f.name).join(" › ");

// A drawer shows at most six rows. Keep a buffer on both sides so a long
// folder tree never starts hundreds of exit animations on the first key.
const rowHeight = 34;
const inset = 4;
const windowRows = 24;
const rowStyle = { "--plan-option-height": rowHeight + "px", "--plan-option-inset": inset + "px" } as CSSProperties;
const windowStart = (top: number, count: number) =>
  Math.max(0, Math.min(Math.floor(top / rowHeight) - 9, count - windowRows));

// Reuse the sidebar order even when ancestors are folded. A display label
// is never a lookup key. Identical visible paths get an ordinal in tree order.
export function folderChoices(folders: FolderRecord[] = [], commands: string[] = []) {
  const choices = new Map<string, Choice>();
  const totals = new Map(commands.map(label => [label, 1]));
  for (const node of orderedTree(folders, [])) {
    const trail = [...node.path.map(({ id, name }) => ({ id, name })), { id: node.id, name: node.label }];
    const label = trailName(trail);
    totals.set(label, (totals.get(label) ?? 0) + 1);
    choices.set(node.id, { label, trail });
  }
  const seen = new Map<string, number>();
  for (const choice of choices.values()) {
    const { label } = choice;
    if (totals.get(label)! < 2) continue;
    let n = (seen.get(label) ?? 0) + 1;
    // The suffix itself may be part of another real folder name.
    while (totals.has(label + " · " + n)) n++;
    seen.set(label, n);
    choice.label = label + " · " + n;
  }
  return choices;
}

export function locationName(page: PlanPage, choices: Map<string, Choice>, root: string) {
  const trail = page.existingFolder;
  if (!trail) return page.path.join(" / ") || root;
  const choice = choices.get(trail.at(-1)!.id);
  return choice && sameTrail(choice.trail, trail) ? choice.label : trailName(trail);
}

// Keep the destination visible even when its ancestors are too long for the
// rail. Derive the split from the actual branch, not punctuation in a name.
export function FolderLabel({ label, trail }: { label: string; trail?: FolderTrail }) {
  if (!trail || trail.length < 2) return <span className="block truncate">{label}</span>;
  const parent = trailName(trail.slice(0, -1));
  const divider = " › ";
  return (
    <span className="flex min-w-0 items-baseline">
      <span className="truncate">{parent}</span>
      <span className="whitespace-pre">{divider}</span>
      <span className="max-w-[70%] shrink-0 truncate">{label.slice(parent.length + divider.length)}</span>
    </span>
  );
}

type Location = Pick<PlanPage, "path" | "existingFolder">;

interface Props {
  page: PlanPage;
  draft: WorkspacePlan;
  choices: Map<string, Choice>;
  onChange: (plan: WorkspacePlan) => void;
}

export function PlanLocation({ page, draft, choices, onChange }: Props) {
  const { t } = useI18n();
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const path = useRef<HTMLInputElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(-1);
  const [start, setStart] = useState(0);
  const [undo, setUndo] = useState<Map<string, Location>>();
  const existing = page.existingFolder;
  const canChoose = !draft.target.fresh && (choices.size > 0 || !!existing);
  const current = locationName(page, choices, t("sidebar.root"));
  const selected = existing && choices.get(existing.at(-1)!.id);
  const canShare = existing && sameTrail(selected?.trail, existing) &&
    draft.pages.some(p => !sameTrail(p.existingFolder, existing));
  const results = useMemo(() => {
    if (!open) return [];
    const terms = query.trim().toLowerCase().split(/[\s/›]+/).filter(Boolean);
    const options = [
      { key: "root", label: t("sidebar.root"), trail: undefined, icon: Layers },
      { key: "new", label: t("plan.newPath"), trail: undefined, icon: FolderPlus },
      ...Array.from(choices, ([key, choice]) => ({ ...choice, key: "folder:" + key, icon: Folder })),
    ];
    return terms.length ? options.filter(opt => terms.every(term => opt.label.toLowerCase().includes(term))) : options;
  }, [choices, open, query, t]);
  const selectedKey = existing ? sameTrail(selected?.trail, existing) ? "folder:" + existing.at(-1)!.id : null
    : page.path.length ? "new" : "root";
  const count = results.length;
  const first = Math.min(start, Math.max(0, count - windowRows));
  const end = Math.min(first + windowRows, count);

  const reveal = useCallback((index: number, reset = false) => {
    const el = list.current;
    if (!el) return;
    if (reset) el.scrollTop = 0;
    if (index >= 0 && count <= windowRows) revealOption(el, id + "-" + index);
    if (index >= 0 && count > windowRows) {
      // Home, End and reopening a selection can jump outside the mounted rows.
      const top = index * rowHeight;
      const bottom = top + rowHeight + 2 * inset;
      el.scrollTop = Math.max(bottom - el.clientHeight, Math.min(el.scrollTop, top));
    }
    setStart(windowStart(el.scrollTop, count));
  }, [count, id]);

  useDismissMenu(open, field, setOpen);
  useLayoutEffect(() => {
    if (!open) return;
    search.current?.focus({ preventScroll: true });
    const el = field.current!;
    const pane = el.closest<HTMLElement>(".plan-pane");
    if (!pane) return;
    // Reveal the drawer in its own scroll area, including on short displays.
    // Only follow the growing edge while the drawer is opening.
    const reveal = () => {
      const rect = el.getBoundingClientRect();
      const bounds = pane.getBoundingClientRect();
      const shift = Math.min(rect.bottom - bounds.bottom + 10, rect.top - bounds.top - 8);
      if (shift > 0) pane.scrollTop += shift;
    };
    reveal();
    return observeSize(el, reveal);
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const index = query.trim() ? 0 : results.findIndex(row => row.key === selectedKey);
    setHighlight(results.length ? index : -1);
    reveal(index, true);
  }, [open, query, results, reveal, selectedKey]);

  function change(location: Location) {
    setUndo(undefined);
    onChange({ ...draft, pages: draft.pages.map(p => p.id === page.id ? { ...p, ...location } : p) });
  }

  function share() {
    if (undo) {
      onChange({ ...draft, pages: draft.pages.map(p => ({ ...p, ...undo.get(p.id) })) });
      setUndo(undefined);
    } else if (canShare) {
      setUndo(new Map(draft.pages.map(p => [p.id, { path: p.path, existingFolder: p.existingFolder }])));
      onChange({ ...draft, pages: draft.pages.map(p => ({ ...p, existingFolder: existing, path: [] })) });
    }
  }

  function toggle() {
    if (open) trigger.current?.focus({ preventScroll: true });
    else setQuery("");
    setOpen(!open);
  }

  function choose(option: (typeof results)[number]) {
    const editPath = option.key === "new";
    if (option.key !== selectedKey) change({ existingFolder: option.trail, path: [] });
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
    if (editPath || !choices.size) requestAnimationFrame(() => path.current?.focus({ preventScroll: true }));
  }

  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") {
      event.preventDefault();
      if (highlight >= first && highlight < end) choose(results[highlight]);
      return;
    }
    if (!count || !["Home", "End", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home" ? 0 : event.key === "End" ? count - 1 :
      event.key === "ArrowDown" ? (highlight + 1) % count : highlight <= 0 ? count - 1 : highlight - 1;
    setHighlight(next);
    reveal(next);
  }

  return (
    <div className="mt-4">
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="text-(--ink-secondary)">{t(canChoose ? "plan.location" : "plan.path")}</span>
        {(canShare || undo) && (
          <button type="button" className="plan-share petal-fade-in" onClick={share}>
            <span key={String(!!undo)} className="petal-fade-in">{t(undo ? "plan.undoAll" : "plan.allHere")}</span>
          </button>
        )}
      </div>
      <div ref={field} className="plan-input petal-field plan-location"
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
        onKeyDown={event => {
          if (!open || event.key !== "Escape" || event.nativeEvent.isComposing || event.keyCode === 229) return;
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          trigger.current?.focus({ preventScroll: true });
        }}>
        <div className="flex items-center gap-2 px-3 min-h-10">
          {!existing && (
            <>
              <Folder className="size-4 shrink-0 text-(--accent)" strokeWidth={1.5} />
              <input ref={path} type="text" className="flex-1 petal-fade-in" aria-label={t("plan.path")}
                value={page.path.join("/")} placeholder={t("sidebar.root")}
                onFocus={() => setOpen(false)}
                onChange={e => change({ path: e.target.value ? e.target.value.split("/") : [] })} />
            </>
          )}
          {canChoose && (
            <button ref={trigger} type="button" className="plan-choose" aria-label={t("plan.chooseFolder")}
              aria-expanded={open} aria-controls={open ? id : undefined} aria-haspopup="listbox"
              aria-describedby={existing ? id + "-current" : undefined}
              onMouseDown={e => e.preventDefault()} onClick={toggle}
              onKeyDown={event => {
                if (event.key !== "ArrowDown" || event.nativeEvent.isComposing || event.keyCode === 229) return;
                event.preventDefault();
                if (open) search.current?.focus({ preventScroll: true });
                else toggle();
              }}>
              {existing && (
                <span id={id + "-current"} key={current} className="plan-chosen petal-fade-in">
                  <FolderOpen strokeWidth={1.5} className="size-4 shrink-0 text-(--accent)" />
                  <PetalTooltip label={current}><FolderLabel label={current} trail={existing} /></PetalTooltip>
                </span>
              )}
              <span className="shrink-0">{t("plan.chooseFolder")}</span>
              <ChevronDown strokeWidth={1.5} className="size-3.5 shrink-0" />
            </button>
          )}
        </div>
        <div inert={!open}>
          <AnimatePresence initial={false}>
            {open && (
              <SettingsDrawer>
                <div className="petal-divider mx-3" />
                <label className="flex items-center px-3 h-9 gap-2 text-(--ink-secondary) bg-(--card-tint-rose)">
                  <Search className="size-3.5 shrink-0" strokeWidth={1.5} />
                  <input ref={search} type="text" role="combobox" aria-label={t("plan.findFolder")}
                    placeholder={t("plan.findFolder")} aria-autocomplete="list" aria-expanded={open}
                    aria-controls={id} aria-activedescendant={highlight >= first && highlight < end ? id + "-" + highlight : undefined}
                    value={query} autoComplete="off" spellCheck={false}
                    onChange={event => setQuery(event.target.value)} onKeyDown={navigate} />
                </label>
                <div id={id} ref={list} role="listbox" aria-label={t("plan.chooseFolder")} tabIndex={-1}
                  className="plan-folder-options petal-scroll" style={rowStyle}
                  onScroll={event => setStart(windowStart(event.currentTarget.scrollTop, count))}>
                  {!results.length && <div className="p-3 text-center text-(--ink-secondary) petal-fade-in" role="status">
                    {t("plan.noFolders")}
                  </div>}
                  {first > 0 && <div aria-hidden="true" style={{ height: first * rowHeight }} />}
                  <AnimatePresence initial={false}>
                    {results.slice(first, end).map((item, offset) => {
                      const i = first + offset;
                      const { key, label, trail, icon: Icon } = item;
                      return (
                        <FilterOption key={key} id={id + "-" + i} selected={key === selectedKey} shortTravel
                          row={{ index: i, total: count, windowed: count > windowRows }}
                          onHover={() => setHighlight(i)} onChoose={() => choose(item)}
                          className={"plan-folder-option" + (i === highlight ? " is-highlighted" : "")}>
                          <Icon strokeWidth={1.5} className="size-3.5 shrink-0" />
                          <PetalTooltip label={label}><FolderLabel label={label} trail={trail} /></PetalTooltip>
                          {key === selectedKey && <Check strokeWidth={1.5} className="size-3.5 ml-auto shrink-0 text-(--accent)" />}
                        </FilterOption>
                      );
                    })}
                  </AnimatePresence>
                  {end < count && <div aria-hidden="true" style={{ height: (count - end) * rowHeight }} />}
                </div>
              </SettingsDrawer>
            )}
          </AnimatePresence>
        </div>
      </div>
      <span key={String(!!existing)} className="block mt-1.5 text-(--ink-muted) text-[11.5px] petal-fade-in">
        {t(existing ? "plan.selectedHint" : canChoose ? "plan.locationHint" : "plan.pathHint")}
      </span>
    </div>
  );
}

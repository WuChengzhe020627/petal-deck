import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { AnimatePresence } from "framer-motion";
import { Check, ChevronDown, CornerDownRight, Folder, FolderOpen, FolderPlus, Layers, Search, X } from "lucide-react";
import { useDismissMenu } from "@/hooks/useDismissMenu";
import { useI18n } from "@/i18n";
import { observeSize } from "@/lib/observeSize";
import {
  availableLevels, sameDestination, sameTrail, validFolderPart, type FolderTrail, type PlacementIssue,
} from "@/lib/planFolders";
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

function parentName(trail: FolderTrail, choices: Map<string, Choice>) {
  const choice = choices.get(trail.at(-1)!.id);
  return choice && sameTrail(choice.trail, trail) ? choice.label : trailName(trail);
}

export function locationName(page: PlanPage, choices: Map<string, Choice>, root: string) {
  return page.existingFolder
    ? [parentName(page.existingFolder, choices), ...page.path].join(" › ")
    : page.path.join(" / ") || root;
}

// Keep the destination visible even when its ancestors are too long for the
// rail. Derive the split from the actual branch, not punctuation in a name.
export function FolderLabel({ label, trail, path }: { label: string; trail?: FolderTrail; path?: string[] }) {
  if (!trail || (trail.length < 2 && !path?.length)) return <span className="block truncate">{label}</span>;
  const divider = " › ";
  const parent = path?.length ? label.slice(0, -divider.length - path.at(-1)!.length) : trailName(trail.slice(0, -1));
  return (
    <span className="flex min-w-0 items-baseline">
      <span className="truncate">{parent}</span>
      <span className="whitespace-pre">{divider}</span>
      <span className="max-w-[70%] shrink-0 truncate">{label.slice(parent.length + divider.length)}</span>
    </span>
  );
}

type Location = Pick<PlanPage, "path" | "existingFolder">;

function SubfolderField({ path, previous, invalid, onChange, onFinish }: {
  path: string[];
  previous: string[];
  invalid: boolean;
  onChange: (value: string[]) => void;
  onFinish: () => void;
}) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const before = useRef(path);
  const filled = !!path.length;
  return (
    <div className="plan-subfolder flex items-center gap-2 pt-2 pl-2 pr-1 pb-1">
      <CornerDownRight className="size-4 shrink-0 text-(--ink-muted)" strokeWidth={1.5} />
      <div className="plan-input petal-field flex min-h-10 flex-1 items-center gap-2 px-3">
        <FolderPlus className="size-4 shrink-0 text-(--accent)" strokeWidth={1.5} />
        <input ref={input} type="text" aria-label={t("plan.subpath")} value={path.join("/")}
          autoComplete="off" placeholder={t("plan.subpathPlaceholder")} aria-invalid={invalid}
          onFocus={() => { before.current = path; }}
          onChange={e => onChange(e.target.value ? e.target.value.split("/") : [])}
          onKeyDown={e => {
            if (e.nativeEvent.isComposing || e.keyCode === 229 || !["Escape", "Enter"].includes(e.key)) return;
            e.preventDefault();
            e.stopPropagation();
            if (e.key === "Escape") onChange(before.current);
            onFinish();
          }} />
        {filled ? (
          <PetalTooltip key="clear" label={t("plan.clearSubpath")}>
            <button type="button" className="plan-icon shrink-0 petal-fade-in" aria-label={t("plan.clearSubpath")}
              onMouseDown={e => e.preventDefault()}
              onClick={() => { input.current?.focus({ preventScroll: true }); onChange([]); }}>
              <X className="size-3.5" strokeWidth={1.5} />
            </button>
          </PetalTooltip>
        ) : previous.length > 0 && (
          <PetalTooltip key="reuse" label={previous.join(" / ")}>
            <button type="button" className="plan-share whitespace-nowrap petal-fade-in"
              onMouseDown={e => e.preventDefault()}
              onClick={() => { input.current?.focus({ preventScroll: true }); onChange(previous); }}>
              {t("plan.reusePath")}
            </button>
          </PetalTooltip>
        )}
      </div>
    </div>
  );
}

interface Props {
  page: PlanPage;
  draft: WorkspacePlan;
  choices: Map<string, Choice>;
  issue?: PlacementIssue;
  onChange: (plan: WorkspacePlan) => void;
}

export function PlanLocation({ page, draft, choices, issue, onChange }: Props) {
  const { t } = useI18n();
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const child = useRef<HTMLDivElement>(null);
  const path = useRef<HTMLInputElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(-1);
  const [start, setStart] = useState(0);
  const [undo, setUndo] = useState<Map<string, Location>>();
  const [previous, setPrevious] = useState<string[]>([]);
  const existing = page.existingFolder;
  const levels = availableLevels(existing);
  const showChild = !!existing && (levels > 0 || page.path.length > 0);
  const canChoose = !draft.target.fresh && (choices.size > 0 || !!existing);
  const current = existing ? parentName(existing, choices) : "";
  const selected = existing && choices.get(existing.at(-1)!.id);
  const canShare = existing && sameTrail(selected?.trail, existing) &&
    draft.pages.some(p => !sameDestination(p, page));
  const invalid = issue === "planFolderTaken" || issue === "planPathDepth" || issue === "planPathInvalid";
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
    if (!open && !showChild) return;
    if (open) search.current?.focus({ preventScroll: true });
    const el = field.current!;
    const sub = child.current;
    const pane = el.closest<HTMLElement>(".plan-pane");
    if (!pane) return;
    // Track the growing picker, then keep the focused destination above the
    // footer when resizing. Never follow a normal wheel scroll.
    const reveal = () => {
      const rect = el.getBoundingClientRect();
      const bounds = pane.getBoundingClientRect();
      if (open) {
        const shift = Math.min(rect.bottom - bounds.bottom + 10, rect.top - bounds.top - 8);
        if (shift > 0) pane.scrollTop += shift;
        return;
      }
      // Closing the picker restores focus to its trigger. Leave that anchor
      // still, even when there is now more room to centre the two fields.
      if (!sub?.contains(document.activeElement)) return;
      const pair = sub.getBoundingClientRect();
      const bottom = pair.bottom;
      const top = bottom - rect.top + 16 <= bounds.height ? rect.top : pair.top;
      if (bottom <= bounds.bottom - 8 && top >= bounds.top + 4) return;
      const gap = Math.max(0, Math.min(30, Math.floor((bounds.height - bottom + top) / 2)));
      if (bottom > bounds.bottom - gap) pane.scrollTop += bottom - bounds.bottom + gap;
      else if (top < bounds.top + gap) pane.scrollTop += top - bounds.top - gap;
    };
    reveal();
    const stops = [observeSize(el, reveal), observeSize(pane, reveal)];
    if (sub && !open) {
      stops.push(observeSize(sub, reveal));
      sub.addEventListener("focusin", reveal);
    }
    return () => {
      stops.forEach(stop => stop());
      sub?.removeEventListener("focusin", reveal);
    };
  }, [open, showChild]);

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
      onChange({ ...draft, pages: draft.pages.map(p => ({ ...p, existingFolder: existing, path: page.path })) });
    }
  }

  function toggle() {
    if (open) trigger.current?.focus({ preventScroll: true });
    else setQuery("");
    setOpen(!open);
  }

  function choose(option: (typeof results)[number]) {
    const editPath = option.key === "new";
    if (option.key !== selectedKey) {
      // A suggested root path only becomes a relative path on explicit reuse.
      // Changing the parent of an already reviewed subpath keeps that subpath.
      let relative = page.path;
      if (option.trail) {
        // If the user explicitly picked the conflicting child in the tree,
        // only the remaining suffix is still new. Never auto-select a match.
        const depth = existing?.length ?? 0;
        const extra = option.trail.slice(depth);
        if ((!existing || sameTrail(existing, option.trail.slice(0, depth))) &&
            extra.every((f, i) => f.name.trim() === page.path[i]?.trim())) {
          relative = page.path.slice(extra.length);
        }
        if (!existing) setPrevious(relative.map(s => s.trim()));
      }
      change({ existingFolder: option.trail, path: option.trail && existing ? relative : [] });
    }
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
          <button type="button" className="plan-share petal-fade-in" disabled={!undo && invalid} onClick={share}>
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
                value={page.path.join("/")} placeholder={t("sidebar.root")} aria-invalid={invalid}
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
      <AnimatePresence initial={false}>
        {showChild && (
          <SettingsDrawer ref={child} className="plan-subfolder-drawer -mr-1">
            <SubfolderField path={page.path} invalid={invalid}
              previous={previous.length <= levels && previous.every(validFolderPart) ? previous : []}
              onFinish={() => trigger.current?.focus({ preventScroll: true })}
              onChange={path => change({ existingFolder: existing, path })} />
          </SettingsDrawer>
        )}
      </AnimatePresence>
      <span key={String(!!existing)} className="block mt-1.5 text-(--ink-muted) text-[11.5px] petal-fade-in">
        {existing ? t(!levels ? "plan.deepest" : levels === 1 ? "plan.lastLevel" : "plan.selectedHint", { levels })
          : t(canChoose ? "plan.locationHint" : "plan.pathHint")}
      </span>
    </div>
  );
}

import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useIsPresent } from "framer-motion";
import { Check, ChevronLeft, ChevronRight, FolderTree, Search, X } from "lucide-react";
import { useI18n } from "@/i18n";
import { observePageFade } from "@/lib/cardFade";
import {
  cardHints, maxPageBatch, organizationSources, organizationTokens, type OrganizationInput,
} from "@/lib/pageOrganization";
import { surfaceEasing, surfaceTransition } from "@/lib/motion";
import type { CardRecord, PageRecord, SpaceRecord } from "@/types/workspace";
import { PlanIcon } from "./PlanEditor";
import { folderChoices, locationName } from "./PlanLocation";
import { Sheet, usePlanMotion } from "./PlanSheet";
import { SettingsDrawer } from "./ui/SettingsDrawer";
import { PetalTooltip } from "./ui/PetalTooltip";
import "./organization.css";

interface Props {
  space?: SpaceRecord;
  pages: PageRecord[];
  cards: CardRecord[];
  model: string;
  onFinish: (selection?: OrganizationInput) => void;
}

export function OrganizationPicker(props: Props) {
  const reduced = usePlanMotion(!!props.space);
  const { t } = useI18n();
  return createPortal(
    <AnimatePresence>
      {props.space && (
        <Sheet reduced={reduced} label={t("organize.choose")} close={() => props.onFinish()}>
          <Picker {...props} space={props.space} reduced={reduced} />
        </Sheet>
      )}
    </AnimatePresence>, document.body,
  );
}

export function Tick({ checked }: { checked: boolean }) {
  return (
    <span aria-hidden className="plan-tick shrink-0">
      {checked && <Check className="petal-fade-in size-3" strokeWidth={1.5} />}
    </span>
  );
}

export function PageFilter({ label, query, onChange }: {
  label: string; query: string; onChange: (query: string) => void;
}) {
  return (
    <label className="org-filter plan-input petal-field">
      <Search className="size-3.5 shrink-0" strokeWidth={1.5} />
      <input type="text" autoComplete="off" aria-label={label} placeholder={label}
        value={query} onChange={e => onChange(e.target.value)}
        onKeyDown={e => {
          if (e.key === "Escape" && query && !e.nativeEvent.isComposing && e.keyCode !== 229) {
            e.stopPropagation();
            e.preventDefault();
            onChange("");
          }
        }} />
    </label>
  );
}

// A filtered result can move by an entire viewport. Keep its entrance
// short and release focus and pointer targets as soon as a row leaves.
export function OrganizationRow({ children, index, reduced, className }: {
  children: ReactNode; index: number; reduced: boolean; className?: string;
}) {
  const present = useIsPresent();
  const ref = useRef<HTMLDivElement>(null);
  const previous = useRef(index);
  useLayoutEffect(() => {
    const dy = Math.sign(previous.current - index) * 5;
    previous.current = index;
    if (!dy || !present || reduced) return;
    const effect = ref.current!.animate([{ translate: "0 " + dy + "px" }, { translate: "0 0" }],
      { duration: 210, easing: surfaceEasing, id: "filter-result" });
    return () => effect.cancel();
  }, [index, reduced, present]);
  return <div className={className} ref={ref} inert={!present} aria-hidden={!present}>{children}</div>;
}

function Picker({ space, pages, cards, model, reduced, onFinish }: Props & { space: SpaceRecord; reduced: boolean }) {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState("");
  const [batch, setBatch] = useState(0);
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [include, setInclude] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const root = t("sidebar.root");
  const rows = useMemo(() => {
    const choices = folderChoices(space.folders, [root]);
    return organizationSources(space, pages).sort((a, b) =>
      Number(!!a.source) - Number(!!b.source)).map(page => ({
        page, from: locationName({ existingFolder: page.source, path: [] }, choices, root),
      }));
  }, [pages, space, root]);
  const hints = useMemo(() => include ? cardHints(rows.map(r => r.page), cards) : undefined, [include, rows, cards]);
  const unfiled = rows.filter(r => !r.page.source);
  const [selected, select] = useState(() =>
    new Set((unfiled.length ? unfiled : rows).slice(0, maxPageBatch).map(r => r.page.id)));
  const text = query.trim().toLowerCase();
  const matched = rows.filter(r => (!selectedOnly || selected.has(r.page.id)) &&
    (!text || (r.page.title + " " + r.from).toLowerCase().includes(text)));
  const start = batch * maxPageBatch;
  const visible = matched.slice(start, start + maxPageBatch);
  const hidden = selected.size - visible.filter(r => selected.has(r.page.id)).length;
  const full = selected.size >= maxPageBatch;

  useLayoutEffect(() => observePageFade(list.current), []);
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [batch, text, selectedOnly]);

  function show(only: boolean) {
    setSelectedOnly(only);
    setQuery("");
    setBatch(0);
  }

  function submit() {
    const { id, name, createdAt } = space;
    const picked = rows.filter(row => selected.has(row.page.id)).map(row => row.page);
    if (picked.length && picked.length <= maxPageBatch)
      onFinish({ target: { id, name, createdAt }, pages: picked, hints: include ? cardHints(picked, cards) : undefined });
  }

  return (
    <>
      <header className="plan-header">
        <h2 className="org-heading font-display">{t("organize.choose")}</h2>
        <PlanIcon icon={X} label={t("settings.close")} onClick={() => onFinish()} />
      </header>
      <div className="plan-body org-pick">
        <aside className="plan-rail petal-scroll">
          <div className="org-kicker"><FolderTree className="size-3.5" strokeWidth={1.5} />{t("organize.source")}</div>
          <PetalTooltip label={space.name}><span className="plan-space mt-1">{space.name}</span></PetalTooltip>
          <div className="org-count flex flex-wrap items-center gap-1 justify-between">
            <span role="status" key={selected.size} className="petal-fade-in">
              {t("organize.selected", { n: selected.size, total: rows.length })}
            </span>
            <button type="button" className="plan-share" aria-pressed={selectedOnly}
              disabled={!selectedOnly && !selected.size} onClick={() => show(!selectedOnly)}>
              {t(selectedOnly ? "organize.showAll" : "organize.showSelected")}
            </button>
          </div>
          <div className="plan-progress"><span style={{ transform: "scaleX(" + selected.size / rows.length + ")" }} /></div>
          <div className="org-choices">
            <button type="button" disabled={!visible.length || selectedOnly} className="plan-button"
              onClick={() => select(new Set(visible.map(row => row.page.id)))}>
              {t(matched.length > maxPageBatch ? "organize.batch" : text ? "organize.selectMatches" : "organize.select")}
            </button>
            {unfiled.length > 0 && unfiled.length < rows.length && unfiled.length <= maxPageBatch && (
              <button type="button" className="plan-button" onClick={() => {
                show(false); select(new Set(unfiled.map(row => row.page.id)));
              }}>{t("organize.top")}</button>
            )}
            <button type="button" className="plan-share" disabled={!selected.size}
              onClick={() => { if (selectedOnly) show(false); select(new Set()); }}>{t("organize.clear")}</button>
          </div>
          {rows.length > maxPageBatch && <p className="org-detail">{t("organize.limit", { n: maxPageBatch })}</p>}
          <div className="petal-divider my-4" />
          <button type="button" role="checkbox" aria-checked={include} aria-label={t("organize.include")}
            className="org-hints" onClick={() => setInclude(!include)}>
            <Tick checked={include} />
            <span>{t("organize.include")}<span className="org-detail block">{t("organize.hint")}</span></span>
          </button>
        </aside>
        <div className="plan-pane org-picker">
          <PageFilter label={t("organize.search")} query={query} onChange={query => { setQuery(query); setBatch(0); }} />
          <div ref={list} className="org-results petal-stage-contents petal-scroll">
            <ul>
              <AnimatePresence initial={false} mode="popLayout">
                {visible.map(({ page, from }, index) => {
                  const checked = selected.has(page.id);
                  const names = hints?.get(page.id);
                  return (
                    <motion.li key={page.id}
                      initial={reduced ? false : { opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, pointerEvents: "none", transition: { duration: reduced ? 0 : 0.1 } }}
                      transition={reduced ? { duration: 0 } : surfaceTransition}>
                      <OrganizationRow index={index} reduced={reduced}>
                        <button type="button" role="checkbox" aria-checked={checked} aria-description={from}
                          aria-label={page.title || t("canvas.untitledPage")} className="org-page"
                          disabled={!checked && full} onClick={() => {
                            const next = new Set(selected);
                            if (checked) next.delete(page.id);
                            else if (!full) next.add(page.id);
                            select(next);
                          }}>
                          <Tick checked={checked} />
                          <div className="flex-1 min-w-0">
                            <span className="block font-medium">{page.title || t("canvas.untitledPage")}</span>
                            <span className="org-detail block">{from}</span>
                            <AnimatePresence initial={false}>
                              {names && <SettingsDrawer>
                                <div className="org-detail mt-0.5">{names.join(" · ")}</div>
                              </SettingsDrawer>}
                            </AnimatePresence>
                          </div>
                        </button>
                      </OrganizationRow>
                    </motion.li>
                  );
                })}
              </AnimatePresence>
            </ul>
            {!visible.length && <p className="org-empty petal-fade-in">{t("organize.empty")}</p>}
          </div>
          {matched.length > maxPageBatch && (
            <div className="org-pager petal-fade-in">
              <PlanIcon icon={ChevronLeft} label={t("organize.previous")} disabled={!batch}
                onClick={() => setBatch(batch - 1)} />
              <span key={batch} className="petal-fade-in">
                {t("organize.range", { start: start + 1, end: start + visible.length, total: matched.length })}
              </span>
              <PlanIcon icon={ChevronRight} label={t("organize.next")} disabled={start + visible.length >= matched.length}
                onClick={() => setBatch(batch + 1)} />
            </div>
          )}
        </div>
      </div>
      <footer className="plan-footer">
        <div className="plan-meta">
          <span className="truncate font-medium text-(--ink-body)">{model}</span>
          <span>{t("organize.cost", { tokens: organizationTokens.toLocaleString(locale) })}</span>
          {hidden > 0 && <button type="button" className="plan-share petal-fade-in"
            onClick={() => show(true)}>{t("organize.hidden", { n: hidden })}</button>}
        </div>
        <div className="plan-actions">
          <span className="flex-1 min-w-[190px]">{t("organize.private")}</span>
          <button type="button" className="plan-button" onClick={() => onFinish()}>{t("sidebar.cancel")}</button>
          <button type="button" className="plan-button plan-primary" disabled={!selected.size}
            onClick={submit}>{t("organize.suggest")}</button>
        </div>
      </footer>
    </>
  );
}

import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ChevronRight, FolderTree, X } from "lucide-react";
import { useI18n } from "@/i18n";
import { usePageGroups } from "@/hooks/usePageGroups";
import { followScroll } from "@/lib/observeSize";
import { observePageFade } from "@/lib/cardFade";
import type { SaveQueue } from "@/lib/saveQueue";
import {
  maxPageBatch, organizationSources, organizationTokens, type OrganizationInput,
} from "@/lib/pageOrganization";
import type { CardRecord, PageRecord, SpaceRecord } from "@/types/workspace";
import { PlanIcon } from "./PlanEditor";
import { cardHints, pageLabels } from "@/lib/pageLabels";
import { folderChoices, locationName } from "./PlanLocation";
import { PlanTick, Sheet } from "./PlanSheet";
import { SettingsDrawer } from "./ui/SettingsDrawer";
import { PetalTooltip } from "./ui/PetalTooltip";
import { ContentHeight } from "./ui/ContentHeight";
import { OrganizationRow, PageFilter } from "./OrganizationList";

interface Props {
  pages: PageRecord[];
  cards: CardRecord[];
  model: string;
  semanticModel?: string;
  saves: SaveQueue;
  indexVersion: number;
  onFinish: (selection?: OrganizationInput) => void;
}

export function OrganizationPicker({ request, ...props }: Props & { request?: { space: SpaceRecord; key: string } }) {
  const reduced = useReducedMotion();
  const { t } = useI18n();
  return createPortal(
    <AnimatePresence>
      {request && (
        <Sheet key={request.key} reduced={reduced} label={t("organize.choose")} close={() => props.onFinish()}>
          <Picker {...props} space={request.space} reduced={reduced} />
        </Sheet>
      )}
    </AnimatePresence>, document.body,
  );
}

function Picker({ space, pages, cards, model, semanticModel, saves, indexVersion, reduced, onFinish }:
  Props & { space: SpaceRecord; reduced: boolean }) {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState("");
  const [batch, setBatch] = useState(0);
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [include, setInclude] = useState(false);
  const [compare, setCompare] = useState(false);
  const semantic = compare && !!semanticModel;
  const list = useRef<HTMLDivElement>(null);
  const release = useRef<(() => void) | undefined>(undefined);
  const root = t("sidebar.root");
  const rows = useMemo(() => {
    const choices = folderChoices(space.folders, [root]);
    const labels = pageLabels(pages, locale);
    return organizationSources(space, pages).sort((a, b) =>
      Number(!!a.source) - Number(!!b.source)).map(page => ({
        page, label: labels.get(page.id)!.label,
        from: locationName({ existingFolder: page.source, path: [] }, choices, root),
      }));
  }, [pages, space, root, locale]);
  const hints = useMemo(() => include ? cardHints(rows.map(r => r.page), cards) : undefined, [include, rows, cards]);
  const unfiled = rows.filter(r => !r.page.source);
  const [selected, select] = useState(() =>
    new Set((unfiled.length ? unfiled : rows).slice(0, maxPageBatch).map(r => r.page.id)));
  const picked = useMemo(() => rows.filter(r => selected.has(r.page.id)).map(r => r.page), [rows, selected]);
  const local = usePageGroups(space.id, semantic ? semanticModel : undefined, picked, cards, indexVersion, saves);
  const blocked = !picked.length || (semantic && !local.data);
  const titleFallback = semantic && local.data?.groups.length === 0;
  const shareCards = picked.some(p => hints?.has(p.id));
  const shareGroups = !!local.data?.groups.length;
  const disclosure = shareGroups
    ? shareCards ? "organize.shareBoth" : "organize.shareGroups"
    : shareCards ? "organize.shareCards" : "organize.private";
  const text = query.trim().toLowerCase();
  const matched = rows.filter(r => (!selectedOnly || selected.has(r.page.id)) &&
    (!text || [r.label, r.from, ...hints?.get(r.page.id) ?? []].join(" ").toLowerCase().includes(text)));
  const start = batch * maxPageBatch;
  const visible = matched.slice(start, start + maxPageBatch);
  const hidden = selected.size - visible.filter(r => selected.has(r.page.id)).length;
  const full = selected.size >= maxPageBatch;

  useLayoutEffect(() => observePageFade(list.current), []);
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0;
    return () => release.current?.();
  }, [batch, text, selectedOnly, rows]);

  function toggleTitles() {
    release.current?.();
    const view = list.current;
    if (text) {
      // Opting into titles also changes which rows match the filter.
      setBatch(0);
      if (view) view.scrollTop = 0;
    } else if (view?.scrollTop && view.firstElementChild) {
      // Expanding dozens of captions above the viewport can displace
      // the current page by hundreds of pixels. Keep its label in view.
      const top = () => view.getBoundingClientRect().top;
      const edge = top();
      const row = [...view.querySelectorAll(".org-page")].find(el => el.getBoundingClientRect().top >= edge - 1);
      if (row) {
        const offset = row.getBoundingClientRect().top - edge;
        release.current = followScroll(view, view.firstElementChild, () => {
          if (row.isConnected) view.scrollTop += row.getBoundingClientRect().top - top() - offset;
        });
      }
    }
    setInclude(!include);
  }

  function show(only: boolean) {
    setSelectedOnly(only);
    setQuery("");
    setBatch(0);
  }

  function submit() {
    const { id, name, createdAt } = space;
    if (blocked || picked.length > maxPageBatch) return;
    onFinish({
      target: { id, name, createdAt }, pages: picked,
      hints: hints && new Map([...hints].filter(([id]) => selected.has(id))),
      similarPages: semantic ? local.data?.groups : undefined,
    });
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
          <div className="petal-divider my-3" />
          <button type="button" role="checkbox" aria-checked={include} aria-label={t("organize.include")}
            aria-description={t("organize.hint")} className="org-hints"
            onClick={toggleTitles}>
            <PlanTick />
            <span>{t("organize.include")}<span className="org-detail block">{t("organize.hint")}</span></span>
          </button>
          {semanticModel !== undefined && (
            <button type="button" role="checkbox" aria-checked={semantic} aria-label={t("organize.semantic")}
              aria-description={t(semanticModel ? "organize.cache" : "organize.off")}
              disabled={!semanticModel} className="org-hints mt-1.5"
              onClick={() => setCompare(!compare)}>
              <PlanTick />
              <span>{t("organize.semantic")}<span className="org-detail block">
                {t(semanticModel ? "organize.cache" : "organize.off")}
              </span></span>
            </button>
          )}
          <AnimatePresence initial={false}>
            {semantic && (
              <SettingsDrawer className="org-coverage">
                <ContentHeight>
                  <div role="status" className="org-detail">
                    {local.data ? <>
                      <span className="font-medium tabular-nums text-(--ink-body)">
                        {t("organize.coverage", { n: local.data.indexed.length, total: picked.length })}
                      </span>
                      <p className="petal-fade-in" key={local.data.groups.length}>
                        {t(titleFallback ? "organize.noGroups" : "organize.groups", { n: local.data.groups.length })}
                      </p>
                    </> : <span className="petal-fade-in">
                      {t(local.failed ? "organize.failed" : local.pending ? "organize.checking" : "organize.pair")}
                    </span>}
                  </div>
                </ContentHeight>
              </SettingsDrawer>
            )}
          </AnimatePresence>
        </aside>
        <div className="plan-pane org-picker">
          <PageFilter label={t(include ? "organize.searchCards" : "organize.search")}
            query={query} onChange={query => { setQuery(query); setBatch(0); }} />
          <div ref={list} className="org-results petal-stage-contents petal-scroll">
            <ul>
              <AnimatePresence initial={false} mode="popLayout">
                {visible.map(({ page, from, label }, index) => {
                  const checked = selected.has(page.id);
                  const names = hints?.get(page.id);
                  const n = local.byId.get(page.id);
                  const badge = checked && local.data && (n ? t("organize.groupBadge", { n }) :
                    t(names ? "organize.titlesOnly" : "organize.titleOnly"));
                  const description = [from, ...names ?? [], badge].filter(Boolean).join(" · ");
                  return (
                    <OrganizationRow key={page.id} index={index} reduced={reduced}>
                      <button type="button" role="checkbox" aria-checked={checked} aria-description={description}
                        aria-label={label} className={semanticModel ? "org-page org-groupable" : "org-page"}
                        disabled={!checked && full} onClick={() => {
                          const next = new Set(selected);
                          if (checked) next.delete(page.id);
                          else if (!full) next.add(page.id);
                          select(next);
                        }}>
                        <PlanTick />
                        <div className="flex-1 min-w-0">
                          <span className="block font-medium">{label}</span>
                          <span className="org-detail block">{from}</span>
                          <AnimatePresence initial={false}>
                            {names && <SettingsDrawer className="org-captions">
                              <div className="org-detail mt-0.5">{names.join(" · ")}</div>
                            </SettingsDrawer>}
                          </AnimatePresence>
                        </div>
                        <AnimatePresence initial={false}>
                          {badge && <motion.span key={badge} aria-hidden className={n ? "org-tag" : "org-detail"}
                            initial={reduced ? false : { opacity: 0, y: 3 }} animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0 }} transition={{ duration: reduced ? 0 : 0.15 }}>
                            {badge}
                          </motion.span>}
                        </AnimatePresence>
                      </button>
                    </OrganizationRow>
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
          <span className="flex-1 min-w-[190px]">
            <span className="petal-fade-in" key={disclosure}>
              {t(disclosure)}
            </span>
          </span>
          <button type="button" className="plan-button" onClick={() => onFinish()}>{t("sidebar.cancel")}</button>
          <button type="button" className="plan-button plan-primary" disabled={blocked}
            onClick={submit}>
            <span className="petal-fade-in" key={String(titleFallback)}>
              {t(titleFallback ? "organize.fromTitles" : "organize.suggest")}
            </span>
          </button>
        </div>
      </footer>
    </>
  );
}

import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowDown, ArrowRight, CircleAlert, FolderTree, X } from "lucide-react";
import { useI18n } from "@/i18n";
import { observePageFade } from "@/lib/cardFade";
import { selectionSpring, surfaceTransition } from "@/lib/motion";
import {
  organizationIssues, sameTarget, validOrganization,
  type Organization, type OrganizationAction, type PageMove,
} from "@/lib/pageOrganization";
import { newFolderCount, sameDestination } from "@/lib/planFolders";
import type { PageRecord, SpaceRecord } from "@/types/workspace";
import { PlanIcon } from "./PlanEditor";
import { folderChoices, locationName, PlanLocation } from "./PlanLocation";
import { OutlineRow, PagePanel, Sheet, usePlanMotion } from "./PlanSheet";
import { OrganizationRow, PageFilter, Tick } from "./OrganizationPicker";
import { OrganizationTree } from "./OrganizationTree";
import { ContentHeight } from "./ui/ContentHeight";
import { SettingsDrawer } from "./ui/SettingsDrawer";

interface Props {
  plan: Organization;
  spaces: SpaceRecord[];
  pages: PageRecord[];
  busy: boolean;
  issue?: string;
  onRun: (draft: Organization, action: OrganizationAction) => void;
  onOpenPage: (spaceId: string, pageId: string) => void;
}

function Summary({ pages }: { pages: PageMove[] }) {
  const { t } = useI18n();
  const moved = pages.filter(p => p.move);
  const folders = newFolderCount(moved);
  return (
    <span key={moved.length + "-" + folders} className="tabular-nums petal-fade-in">
      {t("organize.summary", { move: moved.length, keep: pages.length - moved.length, folders })}
    </span>
  );
}

export function OrganizationView({ plan, pages, spaces, busy, issue, onRun, onOpenPage }: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(plan);
  const [submitted, setSubmitted] = useState<Organization>();
  const [selected, select] = useState(plan.pages[0].id);
  const [overview, setOverview] = useState(true);
  const [query, setQuery] = useState("");
  const [confirm, setConfirm] = useState(false);
  const unique = useId();
  const reduced = usePlanMotion(open);
  const review = useRef<HTMLButtonElement>(null);
  const discard = useRef<HTMLButtonElement>(null);
  const pending = plan.status === "pending";
  const space = open ? spaces.find(s => sameTarget(s, plan.target)) : undefined;
  const root = t("sidebar.root");
  const newPath = t("plan.newPath");
  const choices = useMemo(() => folderChoices(space?.folders, [root, newPath]), [space?.folders, root, newPath]);
  const normalized = useMemo(() => ({
    ...draft, pages: draft.pages.map((p, index) => p.move ? { ...p, path: p.path.map(s => s.trim()) }
      : { ...plan.pages[index], move: false }),
  }), [draft, plan]);
  const dirty = pending && normalized.pages.some((p, i) =>
    p.move !== plan.pages[i].move || !sameDestination(p, plan.pages[i]));
  const checked = useMemo(() => open && pending ? organizationIssues(normalized, { spaces, pages }) : undefined,
    [open, pending, normalized, spaces, pages]);
  const valid = open && pending && !!space && !checked?.issues.size && validOrganization(normalized);
  const count = checked?.moved.length ?? 0;
  const rows = useMemo(() => {
    if (!open) return [];
    const filter = query.trim().toLowerCase();
    return draft.pages.map((move, index) => {
      const from = locationName({ path: [], existingFolder: move.source }, choices, root);
      return {
        move, index, from,
        to: move.move ? locationName(move, choices, root) : t("organize.skip"),
        title: move.title || t("canvas.untitledPage"),
      };
    }).filter(row => !filter || (row.title + " " + row.from).toLowerCase().includes(filter));
  }, [choices, query, draft, open, root, t]);
  const hiddenMoves = !overview && rows.filter(r => r.move.move).length < count;
  const row = rows.find(r => r.move.id === selected) ?? rows[0];
  const page = row?.move;
  const original = row && plan.pages[row.index];
  const current = page && pages.find(p => p.spaceId === space?.id && p.id === page.id && p.createdAt === page.createdAt);
  const problem = page && checked?.issues.get(page.id);
  const firstIssue = checked?.issues.keys().next().value;
  const problemText = problem === "sameFolder" || problem === "pageChanged" ? t(`organize.${problem}`) :
    problem === "planTitleTaken" || problem === "planTitleRepeated" ? t("organize.titleConflict") :
    problem && t(`lumen.${problem}`);
  const notice = !pending ? "" : !space ? t("lumen.planChanged") :
    issue && submitted === draft ? issue : !count ? t("organize.none") :
      !valid && !checked?.issues.size ? t("lumen.planInvalid") : "";

  useLayoutEffect(() => {
    if (open) return () => review.current?.focus({ preventScroll: true });
  }, [open]);
  useLayoutEffect(() => {
    setDraft(plan);
    if (plan.status !== "pending") setOpen(false);
  }, [plan]);

  function close() {
    if (confirm) {
      setConfirm(false);
      requestAnimationFrame(() => discard.current?.focus({ preventScroll: true }));
    } else setOpen(false);
  }

  function submit(action: OrganizationAction) {
    setSubmitted(draft);
    setConfirm(false);
    onRun(action === "discard" ? plan : normalized, action);
  }

  function toggle(move: PageMove) {
    setDraft({ ...draft, pages: draft.pages.map(p => p === move ? { ...p, move: !p.move } : p) });
  }

  function inspect(id: string) {
    select(id);
    setOverview(false);
  }

  function updateGroup(group: PageMove[]) {
    const changes = new Map(group.map(p => [p.id, p]));
    setDraft({ ...draft, pages: draft.pages.map(p => changes.get(p.id) ?? p) });
  }

  return (
    <>
      <div className="petal-reveal mt-2 rounded-[14px] border border-(--card-border) bg-white px-3 py-2.5">
        <ContentHeight>
          <div className="org-kicker">
            <FolderTree className="size-3.5 shrink-0" strokeWidth={1.5} />{t("organize.heading")}
          </div>
          <p className="mt-1 text-(--ink-primary) font-medium">{plan.target.name}</p>
          <p className="org-detail"><Summary pages={normalized.pages} /></p>
          <div className="flex items-center justify-between gap-2 mt-2">
            <button ref={review} type="button" className="plan-button" aria-haspopup="dialog" onClick={() => {
              setQuery("");
              setOverview(true);
              setOpen(true);
            }}>
              {t(pending ? "organize.review" : "organize.view")}
            </button>
            {!pending ? <span role="status" className="org-detail petal-fade-in">
              {t(plan.status === "applied" ? "staging.applied" : "staging.discarded")}
            </span> : dirty && <span className="org-detail petal-fade-in">{t("plan.changed")}</span>}
          </div>
        </ContentHeight>
      </div>
      {createPortal(
        <AnimatePresence>
          {open && (
            <Sheet close={close} reduced={reduced} label={t("organize.heading")}>
              <header className="plan-header">
                <h2 className="org-heading font-display">{t("organize.heading")}</h2>
                <div className="org-status truncate">{plan.target.name}</div>
                <PlanIcon icon={X} label={t("settings.close")} onClick={() => { setConfirm(false); setOpen(false); }} />
              </header>
              <div className="plan-body org-review">
                <div className="plan-rail">
                  <PageFilter label={t("organize.scope")} query={query} onChange={setQuery} />
                  <motion.ol layoutScroll ref={observePageFade} aria-label={t("organize.destination")}
                    className="plan-list petal-scroll petal-stage-contents">
                    <AnimatePresence initial={false} mode="popLayout">
                      {rows.map(({ move, from, to, title }, i) => (
                        <motion.li key={move.id}
                          initial={reduced ? false : { opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, pointerEvents: "none", transition: { duration: reduced ? 0 : 0.1 } }}
                          transition={reduced ? { duration: 0 } : surfaceTransition}>
                          <OrganizationRow className="org-item" index={i} reduced={reduced}>
                            {pending && <button type="button" role="checkbox" aria-checked={move.move}
                              aria-label={t("organize.toggle", { title })} aria-description={from}
                              className="plan-icon shrink-0" disabled={busy || confirm} onClick={() => toggle(move)}>
                              <Tick checked={move.move} />
                            </button>}
                            <OutlineRow title={title} active={!overview && move === page} index={i} onSelect={() => inspect(move.id)}>
                              {!overview && move === page && <motion.span layoutId={unique + "-move"}
                                transition={reduced ? { duration: 0 } : selectionSpring}
                                className="absolute inset-0 rounded-[12px] -z-10 bg-white shadow-(--shadow-active-pill)" />}
                              <span className="min-w-0 flex-1">
                                <span className="block truncate font-medium">{title}</span>
                                <span className="org-route">
                                  <span className="truncate max-w-[36%]">{from}</span>
                                  <ArrowRight className="size-3" strokeWidth={1.5} />
                                  <span key={move.move ? "to" : "keep"} className="petal-fade-in truncate">{to}</span>
                                </span>
                              </span>
                              {checked?.issues.has(move.id) &&
                                <CircleAlert className="size-3.5 petal-fade-in text-(--danger)" strokeWidth={1.5} />}
                            </OutlineRow>
                          </OrganizationRow>
                        </motion.li>
                      ))}
                    </AnimatePresence>
                    {!rows.length && <li className="org-empty petal-fade-in">{t("organize.empty")}</li>}
                  </motion.ol>
                </div>
                <AnimatePresence initial={false} mode="wait">
                  {overview || !page ? (
                    <PagePanel key="tree" id="tree" reduced={reduced}>
                      <OrganizationTree moves={normalized.pages} pages={pages} choices={choices}
                        issues={checked?.issues} reduced={reduced} onSelect={id => { setQuery(""); inspect(id); }} />
                    </PagePanel>
                  ) : (
                    <PagePanel key={"move:" + page.id} id={page.id} reduced={reduced}>
                      <fieldset className="plan-editor" disabled={busy || confirm}>
                        <button type="button" className="plan-share mb-3 inline-flex items-center gap-1.5"
                          onClick={() => setOverview(true)}>
                          <FolderTree className="size-3.5" strokeWidth={1.5} />{t("organize.structure")}
                        </button>
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="font-display text-[24px] leading-tight font-medium text-(--ink-primary)">{row.title}</h3>
                          {current && <button type="button" className="plan-share shrink-0" onClick={() => {
                            setOpen(false);
                            onOpenPage(current.spaceId, page.id);
                          }}>{t("organize.open")}</button>}
                        </div>
                        <div className="org-source">
                          <span className="org-detail">{t("organize.from")}</span>
                          <p>{row.from}</p>
                        </div>
                        <div className="org-direction">
                          <ArrowDown strokeWidth={1.5} className="size-4 shrink-0" />
                          {pending ? <button type="button" className="org-hints" role="checkbox" aria-checked={page.move}
                            onClick={() => toggle(page)}>
                            <Tick checked={page.move} />{t("organize.move")}
                          </button> : <span>{t(page.move ? "organize.to" : "organize.skip")}</span>}
                        </div>
                        <AnimatePresence initial={false}>
                          {page.move && <SettingsDrawer className="org-target">
                            <div className="px-1 pb-1">
                              {pending && space ? (
                                <PlanLocation group page={page} choices={choices}
                                  pages={draft.pages.filter((p, i) => p === page ||
                                    (p.move && original.move && plan.pages[i].move && sameDestination(plan.pages[i], original)))}
                                  issue={problem === "pageChanged" || problem === "sameFolder" ? undefined : problem}
                                  onChange={updateGroup} />
                              ) : <p className="org-source">{row.to}</p>}
                              {problemText && <p role="alert" className="plan-alert petal-fade-in mt-3">{problemText}</p>}
                            </div>
                          </SettingsDrawer>}
                        </AnimatePresence>
                        {!page.move && pending && <p className="org-detail petal-fade-in mt-3">{t("organize.skip")}</p>}
                      </fieldset>
                    </PagePanel>
                  )}
                </AnimatePresence>
              </div>
              <footer className="plan-footer">
                <ContentHeight>
                  <div className="plan-meta">
                    <span className="font-medium text-(--ink-body)"><Summary pages={normalized.pages} /></span>
                    <span>{t("organize.safety")}</span>
                  </div>
                  {notice && <p role="alert" className="plan-alert mt-1 petal-fade-in">{notice}</p>}
                  {pending && (
                    <div className="plan-actions">
                      {confirm ? <>
                        <span className="text-(--danger) petal-fade-in">{t("organize.confirm")}</span>
                        <button type="button" className="plan-button petal-fade-in" autoFocus onClick={close}>{t("sidebar.cancel")}</button>
                        <button type="button" className="plan-button plan-danger petal-fade-in" onClick={() => submit("discard")}
                          disabled={busy}>{t("plan.discard")}</button>
                      </> : <>
                        <button ref={discard} type="button" className="plan-button" disabled={busy}
                          onClick={() => setConfirm(true)}>{t("staging.discard")}</button>
                        {firstIssue && space && <button type="button" className="plan-share petal-fade-in"
                          onClick={() => { setQuery(""); inspect(firstIssue); }}>
                          {t("organize.conflicts", { n: checked!.issues.size })}
                        </button>}
                        <div className="flex-1" />
                        {dirty && <button type="button" className="plan-button petal-fade-in" disabled={busy || !valid}
                          onClick={() => submit("save")}>{t("plan.save")}</button>}
                        {hiddenMoves && <button type="button" className="plan-button petal-fade-in" disabled={busy}
                          onClick={() => { setQuery(""); setOverview(true); }}>
                          {t("organize.reviewAll")}
                        </button>}
                        <button type="button" className="plan-button plan-primary" disabled={busy || !valid || !count || hiddenMoves}
                          onClick={() => submit("apply")}>
                          <span className="petal-fade-in" key={count}>{t(count === 1 ? "organize.one" : "organize.apply", { n: count })}</span>
                        </button>
                      </>}
                    </div>
                  )}
                </ContentHeight>
              </footer>
            </Sheet>
          )}
        </AnimatePresence>, document.body,
      )}
    </>
  );
}

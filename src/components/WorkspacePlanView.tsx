import { useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useIsPresent } from "framer-motion";
import { Check, CheckCircle2, CircleAlert, FileText, FolderTree, LoaderCircle, Pencil, Square, X } from "lucide-react";
import { useI18n } from "@/i18n";
import { panelSpring, selectionSpring, surfaceTransition } from "@/lib/motion";
import { observePageFade } from "@/lib/cardFade";
import { observeSize } from "@/lib/observeSize";
import { newFolderCount, placementIndex, placementIssues, sameDestination, type PlacementIssue } from "@/lib/planFolders";
import type { PageRecord, SpaceRecord } from "@/types/workspace";
import { maxAttempts, pageTokens, validWorkspacePlan, type PlanAction, type WorkspacePlan } from "@/lib/workspacePlan";
import { remainingMicros, fetchPlanPrice, type PlanPrice } from "@/lib/planCost";
import { ContentHeight } from "./ui/ContentHeight";
import { PetalTooltip } from "./ui/PetalTooltip";
import { PlanCanvas } from "./PlanCanvas";
import { PlanEditor, PlanIcon } from "./PlanEditor";
import { FolderLabel, folderChoices, locationName } from "./PlanLocation";
import "./workspacePlan.css";

interface Props {
  plan: WorkspacePlan;
  spaces: SpaceRecord[];
  pages: PageRecord[];
  busy: boolean;
  generating: boolean;
  issue?: string;
  onRun: (draft: WorkspacePlan, action: PlanAction) => void;
  onStop: () => void;
}

function counts(plan: WorkspacePlan) {
  const total = plan.pages.reduce((n, p) => n + p.count, 0);
  const done = plan.pages.filter(p => p.cards).length;
  return { total, done, complete: done === plan.pages.length };
}

function PlanCounts({ plan }: { plan: WorkspacePlan }) {
  const { t } = useI18n();
  const { total } = counts(plan);
  return (
    <span className="tabular-nums">
      {t(plan.pages.length === 1 ? "plan.onePage" : "plan.pages", { n: plan.pages.length })}
      {" · "}
      {t(total === 1 ? "plan.oneCard" : "plan.cards", { n: total })}
    </span>
  );
}

// Generation may span an OS motion preference change. Subscribe only while
// the sheet is open and share one live setting across the rail and preview.
const motionPreference = typeof window === "undefined" ? null : window.matchMedia("(prefers-reduced-motion: reduce)");
function watchMotion(update: () => void) {
  motionPreference?.addEventListener("change", update);
  return () => motionPreference?.removeEventListener("change", update);
}
const noWatch = () => () => {};
const readMotion = () => motionPreference?.matches ?? true;

function Sheet({ children, close, reduced }: { children: ReactNode; close: () => void; reduced: boolean }) {
  const { t } = useI18n();
  const present = useIsPresent();
  const dialog = useRef<HTMLDivElement>(null);
  const dismiss = useEffectEvent(close);
  useLayoutEffect(() => {
    if (!present) return;
    const el = dialog.current!;
    el.focus({ preventScroll: true });
    function keys(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      if (!el.contains(e.target as Node) && e.target !== document.body) return;
      // A just-disabled submit button can leave focus on the document.
      if (e.key === "Escape" && e.target === document.body) {
        e.preventDefault();
        dismiss();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && ["f", "[", "]"].includes(e.key.toLowerCase())) {
        e.preventDefault();
        return;
      }
      if (e.key !== "Tab") return;
      const controls = el.querySelectorAll<HTMLElement>(
        'button:enabled:not([tabindex="-1"], [inert] *), input:enabled:not([inert] *), textarea:enabled:not([inert] *)',
      );
      if (e.target === el || e.target === document.body ||
        e.target === controls[e.shiftKey ? 0 : controls.length - 1]) {
        e.preventDefault();
        controls[e.shiftKey ? controls.length - 1 : 0]?.focus();
      }
    }
    window.addEventListener("keydown", keys, true);
    return () => window.removeEventListener("keydown", keys, true);
  }, [present]);

  return (
    <motion.div
      inert={!present}
      aria-hidden={!present}
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      transition={{ duration: reduced ? 0 : 0.16 }}
      className="fixed inset-0 z-50 grid place-items-center bg-[#231C20]/20 backdrop-blur-[5px] aria-hidden:pointer-events-none"
      onMouseDown={e => { if (e.target === e.currentTarget) close(); }}
      onDrop={e => { e.preventDefault(); e.stopPropagation(); }}
    >
      <motion.div ref={dialog} role="dialog" aria-modal="true" aria-label={t("plan.heading")} tabIndex={-1}
        onKeyDown={e => {
          if (e.key === "Escape" && !e.defaultPrevented && !e.nativeEvent.isComposing && e.keyCode !== 229) {
            e.preventDefault();
            close();
          }
        }}
        initial={reduced ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: reduced ? 0 : 5, transition: { duration: reduced ? 0 : 0.15 } }}
        transition={reduced ? { duration: 0 } : { ...panelSpring, opacity: { duration: 0.16 } }}
        className="plan-dialog petal-island outline-none">
        {children}
      </motion.div>
    </motion.div>
  );
}

function OutlineRow({ title, active, index, onSelect, children }: {
  title: string;
  active: boolean;
  index: number;
  onSelect: () => void;
  children: ReactNode;
}) {
  const present = useIsPresent();
  const row = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const item = row.current?.closest("li");
    const list = item?.parentElement;
    if (!present || !active || !list || !item) return;
    // Use layout offsets, independent of the painted reorder animation.
    const reveal = () => {
      const { offsetTop, offsetHeight, offsetLeft, offsetWidth } = item;
      list.scrollTop = Math.max(offsetTop + offsetHeight - list.clientHeight, Math.min(offsetTop, list.scrollTop));
      list.scrollLeft = Math.max(offsetLeft + offsetWidth - list.clientWidth, Math.min(offsetLeft, list.scrollLeft));
    };
    reveal();
    return observeSize(list, reveal);
  }, [active, present, index]);
  return (
    <button ref={row} type="button" inert={!present} aria-hidden={!present} aria-label={title}
      aria-current={active ? "page" : undefined} className="plan-row" onClick={onSelect}>
      {children}
    </button>
  );
}

function PagePanel({ id, children, reduced }: { id: string; children: ReactNode; reduced: boolean }) {
  const present = useIsPresent();
  return (
    <motion.div ref={observePageFade} inert={!present} aria-hidden={!present}
      data-plan-page={id}
      initial={reduced ? false : { opacity: 0, y: 11 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduced ? 0 : 0.32, ease: [0.22, 0.52, 0.32, 1] }}
      exit={{ opacity: 0, transition: { duration: reduced ? 0 : 0.105 } }}
      className="petal-scroll petal-stage-contents plan-pane">
      {children}
    </motion.div>
  );
}

type Draft = { value: WorkspacePlan; budget: string; limited: boolean };

const dollars = (micros: number) => (micros / 1_000_000).toFixed(6).replace(/(\.\d\d\d*?)0+$/, "$1");

function initial(plan: WorkspacePlan): Draft {
  const { limitMicros } = plan;
  return { value: plan, limited: !!limitMicros, budget: limitMicros ? dollars(limitMicros) : "0.20" };
}

function normalize({ value, limited, budget }: Draft): WorkspacePlan {
  const usd = budget.trim().replace(",", ".");
  const valid = /^(?:\d+|\d*\.\d{1,6})$/.test(usd) && +usd > 0 && +usd <= 100;
  return {
    ...value,
    target: value.target.fresh ? { ...value.target, name: value.target.name.trim() } : value.target,
    pages: value.pages.map(p => ({
      ...p, title: p.title.trim(), path: p.path.map(name => name.trim()),
    })),
    limitMicros: value.pages.every(p => p.cards) ? value.limitMicros :
      !limited ? 0 : valid ? Math.round(+usd * 1_000_000) : -1,
  };
}

function modified(draft: WorkspacePlan, plan: WorkspacePlan) {
  return draft.limitMicros !== plan.limitMicros || draft.target.name !== plan.target.name ||
    draft.pages.length !== plan.pages.length || draft.pages.some((p, i) => {
      const saved = plan.pages[i];
      return p.id !== saved.id || p.title !== saved.title || p.count !== saved.count ||
        p.brief !== saved.brief || !sameDestination(p, saved);
    });
}

export function WorkspacePlanView({ plan, spaces, pages, issue, busy, generating, onStop, onRun }: Props) {
  const { t, locale } = useI18n();
  const unique = useId();
  const [open, setOpen] = useState(false);
  const reduced = useSyncExternalStore(open ? watchMotion : noWatch, readMotion);
  const review = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState(false);
  const [selected, select] = useState(plan.pages[0].id);
  const [confirm, setConfirm] = useState(false);
  const [price, setPrice] = useState<PlanPrice | null>();
  const [draft, setDraft] = useState(() => initial(plan));
  const [submitted, setSubmitted] = useState<Draft>();
  useLayoutEffect(() => {
    if (open) return () => review.current?.focus({ preventScroll: true });
  }, [open]);
  const pending = plan.status === "pending";
  const { value, limited, budget } = draft;
  const { done, complete, total } = counts(value);
  const page = value.pages.find(p => p.id === selected) ?? value.pages[0];
  const normalized = useMemo(() => normalize(draft), [draft]);
  const dirty = modified(normalized, plan);
  const valid = useMemo(() => validWorkspacePlan(normalized), [normalized]);
  const space = open && !plan.target.fresh ? spaces.find(s => s.id === plan.target.id &&
    s.createdAt === plan.target.createdAt && s.name === plan.target.name) : undefined;
  const rootLabel = t("sidebar.root");
  const newLabel = t("plan.newPath");
  const choices = useMemo(() => folderChoices(space?.folders, [rootLabel, newLabel]),
    [space?.folders, rootLabel, newLabel]);
  const destinations = useMemo(() => placementIndex(space, pages), [space, pages]);
  const problems = useMemo(() => open && pending && !generating
    ? placementIssues(normalized, destinations) : new Map<string, PlacementIssue>(),
    [open, pending, generating, normalized, destinations]);
  const blocked = open && pending && !plan.target.fresh && !space;
  const problemPage = problems.has(page.id) ? page : value.pages.find(p => problems.has(p.id));
  const problem = problemPage && problems.get(problemPage.id);
  const additions = open && pending && complete && valid && !problem && !blocked
    ? newFolderCount(normalized.pages) : undefined;
  const editingPage = pending && !generating && (!page.cards || editing);
  const next = value.pages.find(p => !p.cards);
  const ready = generating || plan.attempts > 0;
  const step = !pending ? 3 : complete && !editing ? 2 : generating ? 1 : 0;
  const showCost = pending && !complete;
  const requests = value.pages.length - done;
  const maxOutput = value.pages.reduce((n, p) => n + (p.cards ? 0 : pageTokens(p.count)), 0);
  const used = plan.spentMicros + (plan.reservedMicros ?? 0);
  const estimate = open && showCost && price && valid ? remainingMicros(normalized, price) : undefined;
  const notice = !pending || generating ? "" :
    blocked ? t("lumen.planChanged") :
    problem ? t(`lumen.${problem}`) :
    normalized.limitMicros < 0 ? t("plan.limit") :
    !valid ? t("plan.invalid") :
    !showCost ? "" :
    !done && plan.attempts >= maxAttempts ? t("plan.depleted") :
    plan.attempts + requests > maxAttempts ? t("plan.exhausted") :
    limited && price === null ? t("plan.unavailable") :
    limited && estimate !== undefined && used + estimate > normalized.limitMicros
      ? t("plan.exceeded") : "";

  useLayoutEffect(() => {
    // A committed revision supersedes the local editor. Closing just the
    // sheet keeps unsaved input, including incomplete paths and decimal text.
    setDraft(initial(plan));
    if (plan.status !== "pending") setOpen(false);
  }, [plan]);

  useEffect(() => {
    if (!open || !showCost) return;
    const task = new AbortController();
    setPrice(undefined);
    void fetchPlanPrice(plan.model, task.signal)
      .catch(() => null)
      .then(rate => { if (!task.signal.aborted) setPrice(rate); });
    return () => task.abort();
  }, [open, showCost, plan.model]);

  function close() {
    if (confirm) setConfirm(false);
    else setOpen(false);
  }

  function update(value: WorkspacePlan) {
    setDraft({ ...draft, value });
  }

  function submit(action: PlanAction) {
    // A rejected save leaves the local draft dirty. Keep its error visible
    // until the user changes that draft, including on a failed preflight.
    setSubmitted(draft);
    onRun(action === "save" || action === "generate" ? normalized : plan, action);
  }

  const destination = t(plan.target.fresh ? "plan.newSpace" : "plan.existing");
  const progress = t("plan.progress", { done, total: plan.pages.length });
  const stop = (
    <button type="button" className="plan-button" onClick={onStop}>
      <Square className="size-3.5" strokeWidth={1.5} />
      {t("plan.stop")}
    </button>
  );
  return (
    <>
      <div className="petal-reveal mt-2 rounded-[14px] border border-(--card-border) bg-white px-3 py-2.5">
        <ContentHeight>
          <div className="flex gap-2 items-center text-(--accent-hover) text-[11.5px] font-medium">
            <FolderTree className="size-3.5 shrink-0" strokeWidth={1.5} />
            {destination}
          </div>
          <p className="mt-1 text-(--ink-primary) font-medium">{plan.target.name}</p>
          <div className="text-[11.5px] text-(--ink-secondary)">
            <PlanCounts plan={plan} />
            {dirty && pending && <span className="petal-fade-in"> · {t("plan.changed")}</span>}
          </div>
          {pending && ready && (
            <div role="status" className="mt-1 petal-fade-in text-[11.5px] text-(--accent-hover)">
              {progress}
              <div className="plan-progress">
                <span style={{ transform: "scaleX(" + done / plan.pages.length + ")" }} />
              </div>
            </div>
          )}
          {issue && !open && pending && <p role="alert" className="plan-alert mt-2">{issue}</p>}
          <div className="flex flex-wrap items-center justify-between mt-2 gap-1.5">
            {!pending && <span role="status" className="text-[12px] text-(--ink-secondary)">
              {t(plan.status === "applied" ? "staging.applied" : "staging.discarded")}
            </span>}
            <button ref={review} type="button" className="plan-button" aria-haspopup="dialog"
              onClick={() => setOpen(true)}>{t(pending ? "plan.review" : "plan.view")}</button>
            {generating && !open && stop}
          </div>
        </ContentHeight>
      </div>
      {createPortal(
        <AnimatePresence>
          {open && (
            <Sheet close={close} reduced={reduced}>
              <header className="plan-header">
                <h2 className="font-display text-[22px] leading-tight text-(--ink-primary) font-medium">
                  {t("plan.heading")}
                </h2>
                <ol className="plan-steps">
                  {(["plan.outline", "plan.generate", "plan.preview", "plan.apply"] as const).map((label, i) => (
                    <li key={label} aria-current={i === step ? "step" : undefined}
                      className="relative isolate px-2.5 py-1">
                      {step === i && <motion.span layoutId={unique + "-step"}
                        transition={reduced ? { duration: 0 } : selectionSpring}
                        className="absolute inset-0 -z-10 rounded-full border border-(--card-border) bg-white shadow-(--shadow-active-pill)" />}
                      {i === 3 && !pending ? t(plan.status === "applied" ? "staging.applied" : "staging.discarded") : t(label)}
                    </li>
                  ))}
                </ol>
                <PlanIcon icon={X} label={t("settings.close")} onClick={() => { setConfirm(false); setOpen(false); }} />
              </header>
              <div className="plan-body">
                <div className="plan-rail">
                  <div className="text-[11.5px] text-(--accent-hover) font-medium">{destination}</div>
                  {plan.target.fresh && pending && !generating && (!complete || editing) ? (
                    <div className="petal-name-line mt-1 flex items-center gap-1">
                      <input type="text" className="plan-space" aria-label={t("sidebar.spaceNamePlaceholder")}
                        placeholder={t("sidebar.spaceNamePlaceholder")} disabled={busy}
                        value={value.target.name} onChange={e => update({
                          ...value, target: { ...value.target, name: e.target.value },
                        })} />
                      <Pencil aria-hidden className="size-3 text-(--ink-muted) shrink-0" strokeWidth={1.5} />
                    </div>
                  ) : (
                    <PetalTooltip label={value.target.name}>
                      <span className="plan-space mt-1">{value.target.name}</span>
                    </PetalTooltip>
                  )}
                  <div className="mt-1 text-[11.5px] text-(--ink-secondary)"><PlanCounts plan={value} /></div>
                  <motion.ol layoutScroll ref={observePageFade} className="plan-list petal-scroll petal-stage-contents">
                    <AnimatePresence mode="popLayout" initial={false}>
                      {value.pages.map((p, i) => (
                        <motion.li key={p.id} layout={reduced ? false : "position"}
                          exit={{ opacity: 0, pointerEvents: "none", transition: { duration: reduced ? 0 : 0.14 } }}
                          transition={reduced ? { duration: 0 } : surfaceTransition}>
                          <OutlineRow title={p.title || t("canvas.untitledPage")} active={p.id === page.id} index={i}
                            onSelect={() => select(p.id)}>
                            {p.id === page.id && <motion.span layoutId={unique + "-page"}
                              transition={reduced ? { duration: 0 } : selectionSpring}
                              className="absolute inset-0 rounded-[12px] -z-10 bg-white shadow-(--shadow-active-pill)" />}
                            <span className="min-w-0 flex-1">
                              <span key={(p.existingFolder?.at(-1)?.id ?? "") + (p.path.length ? "-new" : "")}
                                className="block text-[11px] text-(--ink-secondary) petal-fade-in">
                                <FolderLabel label={locationName(p, choices, rootLabel)} trail={p.existingFolder} path={p.path} />
                              </span>
                              <span className="block truncate font-medium">{p.title || t("canvas.untitledPage")}</span>
                            </span>
                            <span className="shrink-0 text-[11px] text-(--ink-muted) tabular-nums">
                              {problems.has(p.id) ? <CircleAlert className="size-3.5 petal-fade-in text-(--danger)" strokeWidth={1.5} /> :
                                p.cards ? <CheckCircle2 className="size-3.5 petal-fade-in text-(--accent)" strokeWidth={1.5} /> :
                                generating && next?.id === p.id ?
                                  <LoaderCircle strokeWidth={1.5} className="size-3.5 text-(--accent) motion-safe:animate-spin" /> :
                                  String(i + 1).padStart(2, "0")}
                            </span>
                          </OutlineRow>
                        </motion.li>
                      ))}
                    </AnimatePresence>
                  </motion.ol>
                  {ready && <div role="status" className="plan-ready petal-fade-in">
                    {t("plan.progress", { done, total: value.pages.length })}
                    <div className="plan-progress">
                      <span style={{ transform: "scaleX(" + done / value.pages.length + ")" }} />
                    </div>
                  </div>}
                </div>
                <AnimatePresence initial={false} mode="wait">
                  <PagePanel id={page.id} reduced={reduced} key={page.id + (editingPage ? "-editor" : page.cards ? "-preview" : "-pending")}>
                    {editingPage ? (
                      <PlanEditor page={page} total={total} draft={value} choices={choices}
                        issue={problems.get(page.id)} onChange={update} select={select} locked={busy} />
                    ) : (
                      <div>
                        <p className="text-[11.5px] [overflow-wrap:anywhere] text-(--ink-secondary)">{locationName(page, choices, rootLabel)}</p>
                        <h3 className="mb-4 mt-1 text-[26px] font-display leading-tight font-medium text-(--ink-primary)">{page.title}</h3>
                        {page.cards ? <PlanCanvas cards={page.cards} /> : (
                          <div className="space-y-3">
                            <p className="whitespace-pre-wrap select-text">{page.brief}</p>
                            {pending && <p className="flex items-center gap-2 text-(--accent-hover)">
                              <FileText className="size-4" strokeWidth={1.5} />
                              {t(generating && next?.id === page.id ? "plan.running" : "plan.awaiting")}
                            </p>}
                          </div>
                        )}
                      </div>
                    )}
                  </PagePanel>
                </AnimatePresence>
              </div>
              <footer className="plan-footer">
                <ContentHeight>
                  <div className="plan-meta">
                    <span className="text-(--ink-body) font-medium truncate">{plan.model}</span>
                    {used > 0 && <span>{t("plan.used", { usd: "$" + dollars(used) })}</span>}
                    {plan.unpriced && <span>{t("plan.unknown")}</span>}
                    {showCost && !generating && estimate !== undefined &&
                      <span className="text-(--accent-hover)">{t("plan.estimate", { usd: "$" + dollars(estimate) })}</span>}
                  </div>
                  {showCost && !generating && (
                    <div className="petal-fade-in plan-budget">
                      <div>
                        <p className="font-medium text-(--ink-body)">{t("plan.remaining", {
                          requests, left: maxAttempts - plan.attempts, tokens: maxOutput.toLocaleString(locale),
                        })}</p>
                        <p>{t("plan.scope")}</p>
                      </div>
                      <div className="flex gap-4 items-center flex-wrap">
                        <label className="flex items-center gap-2 text-(--ink-body) font-medium">
                          {t("plan.budget")}
                          <input className="plan-input petal-field px-2 py-1.5 text-[13px] w-[74px] text-right"
                            type="text" inputMode="decimal" disabled={busy || !limited} value={limited ? budget : ""}
                            aria-label={t("plan.budget")} onChange={e => setDraft({ ...draft, budget: e.target.value })} />
                        </label>
                        <button type="button" role="checkbox" disabled={busy} aria-checked={!limited}
                          className="flex shrink-0 items-center gap-1.5 text-(--ink-body) rounded-lg p-1"
                          onClick={() => setDraft({ ...draft, limited: !limited })}>
                          <span className="plan-tick">{!limited && <Check className="petal-fade-in size-3" strokeWidth={1.5} />}</span>
                          {t("plan.requestsOnly")}
                        </button>
                      </div>
                    </div>
                  )}
                  {pending && complete && <p key={additions} className="petal-fade-in mt-1">
                    {additions ? t(additions === 1 ? "plan.oneFolder" : "plan.folders", { n: additions }) :
                      t(additions === 0 && !value.target.fresh ? "plan.pagesOnly" : "plan.safety")}
                  </p>}
                  {pending && (notice || (issue && (!dirty || submitted === draft))) && (
                    <p className="plan-alert mt-1 petal-fade-in" role="alert">
                      {notice || issue}
                      {problemPage && !blocked && (!editingPage || problemPage.id !== page.id) && (
                        <button className="plan-share ml-2 underline underline-offset-2" type="button"
                          onClick={() => { select(problemPage.id); setEditing(!!problemPage.cards); }}>
                          {t("plan.reviewPage")}
                        </button>
                      )}
                    </p>
                  )}
                  {pending && (
                    <div className="plan-actions">
                      {confirm ? (
                        <>
                          <span className="text-(--danger) petal-fade-in">{t("plan.confirm")}</span>
                          <button type="button" className="plan-button" autoFocus onClick={() => setConfirm(false)}>
                            {t("sidebar.cancel")}
                          </button>
                          <button type="button" className="plan-button plan-danger" disabled={busy}
                            onClick={() => { setConfirm(false); submit("discard"); }}>
                            {t("plan.discard")}
                          </button>
                        </>
                      ) : generating ? stop : (
                        <>
                          <button type="button" className="plan-button" disabled={busy} onClick={() => setConfirm(true)}>
                            {t("staging.discard")}
                          </button>
                          <div className="flex-1 min-w-0">
                            {showCost && !limited ? <span className="text-(--danger)">{t("plan.noCap")}</span> :
                              dirty ? <span className="petal-fade-in">{t("plan.changed")}</span> :
                              showCost && price === undefined && t("plan.estimating")}
                          </div>
                          {page.cards && (
                            <button type="button" className="plan-button" disabled={busy}
                              onClick={() => setEditing(!editing)}>
                              {t(editing ? "plan.preview" : "plan.edit")}
                            </button>
                          )}
                          {(!complete || editing || dirty) && (
                            <button type="button" className="plan-button" disabled={busy || !dirty || !valid || !!problem || blocked}
                              onClick={() => submit("save")}>{t("plan.save")}</button>
                          )}
                          {complete ? (
                            <button type="button" className="plan-button plan-primary"
                              disabled={busy || dirty || editing || !valid || !!notice} onClick={() => submit("apply")}>
                              {t("plan.commit")}
                            </button>
                          ) : (
                            <button type="button" className="plan-button plan-primary"
                              disabled={busy || !!notice || !valid || (limited && !price)}
                              onClick={() => { setEditing(false); submit("generate"); }}>
                              {t(ready ? "plan.resume" : "plan.start")}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </ContentHeight>
              </footer>
            </Sheet>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}

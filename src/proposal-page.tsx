// ONE PROPOSAL'S PAGE - everything about it in one place, opened by clicking it in any table.
// Each section can be edited by the people allowed to; the core team also makes the intake decision here.
import { ReactNode, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  APP_TITLE, ARCHIVED_STATUSES, BUDGET_PAIRS, Field, PENDING_LABEL, PEOPLE, PROPOSERS_SEE_EVALUATION, QUICK_INFO, SCORE_CRITERIA,
  SCORE_DOMAINS, SFAS, scoreField,
} from "./config";
import {
  Bubble, FormInputs, FormValues, HideEmptyContext, Icon, InlineConfirm, Message, Pills, SaveLabel, ScoreChip, SfaRankContext, ShowFields, editTest,
  initialValues,
} from "./components";
import {
  Access, Proposal, Value, appliesTo, asList, canSee, canView, isSubmitter, canViewField, cleanValue, dateChange, editableGroup, fieldDef,
  fieldsIn, isArchived, isCoreTeam, isEvaluator, isFinished, isOverBudget, isPending, isProposer, maturityCleanup,
  moneyChange, scoreTone, sfaValue, showValue, statusLabel, workTypeViewChange, dashed, closedHome } from "./logic";
import {
  Activity, decideIntake, reopenProposal, returnToIntake, saveProposal, setSfaRank, useAccess, useActivity, useProposal,
  useSfaRanks,
} from "./store";
import { Flash, LoadError, PageProps, errorText } from "./pages";
import { Focus, WorkflowSection, advancedJustNow } from "./workflow";
import { Expand, tokenMs } from "./motion";
import { FilesSection } from "./files";
import { ViewerSfas, earlierGaps, stageLabels, stageNumber, stageOfField, viewerSfas, workflowOf } from "./workflow-rules";

/** Names the browser tab while a message stands in for the proposal. */
function TabTitle({ title }: { title: string }) {
  useEffect(() => { document.title = `${title} · ${APP_TITLE}`; }, [title]);
  return null;
}

export function ProposalPage({ id, person, flash, onBack, backLabel }: PageProps & {
  id: number; onBack: () => void; backLabel: string;
}) {
  const proposal = useProposal(id);
  const access = useAccess();
  const back = <button className="btn-tertiary back usa-button usa-button--unstyled" onClick={onBack}><Icon name="back" /> Back to {backLabel}</button>;
  if (proposal.error || access.error) return <>{back}<LoadError error={proposal.error ?? access.error} /></>;
  if (!proposal.isFetched || !access.data) return <>{back}<p className="caption">Loading work item…</p></>;
  const p = proposal.data;
  if (!p) {
    return <>{back}<TabTitle title="Work not found" /><h1>Work not found</h1>
      <Message kind="info">There is no Work {id}. It may have been removed by a demo reset.</Message></>;
  }
  if (!canView(person, p, access.data)) {
    return <>{back}<TabTitle title={`Work ${id}`} /><h1>Work {id}</h1>
      <Message kind="info">Work {id} is not visible to your role ({person}, {PEOPLE[person].title}).</Message></>;
  }
  return <ProposalView proposal={p} access={access.data} person={person} flash={flash} onBack={onBack} back={back} />;
}

function ProposalView({ proposal: p, access, person, flash, onBack, back }: PageProps & {
  proposal: Proposal; access: Access; onBack: () => void; back: ReactNode;
}) {
  // The browser tab and history name the proposal, clipped to about 60 characters
  const tabName = String(p.Title).length > 60 ? String(p.Title).slice(0, 59).trimEnd() + "…" : String(p.Title);
  useEffect(() => { document.title = `${tabName} · ${APP_TITLE}`; }, [tabName]);
  const canEdit = editTest(person, p, access);
  const showEvaluation = isEvaluator(person) || PROPOSERS_SEE_EVALUATION;
  const proposer = isProposer(person);
  const viewer = viewerSfas(person, access);
  // SFA Priority: one box per tagged SFA; the core team sets any, an SFA manager only their own
  const ranks = {
    sfas: asList(p.SFA),
    canEditSfa: (sfa: string) => isCoreTeam(person) || (!proposer && (viewer ?? []).includes(sfa)),
  };
  // The Workflow section: the current stage starts open; the tracker and "missing item" links open others
  const current = isPending(p) ? 1 : stageNumber(p.Stage);
  const [open, setOpen] = useState(() => new Set([current]));
  const [focus, setFocus] = useState<Focus | null>(null);
  // The stage moved: open the new current stage. Moving forward plays the stage-advance sequence (motion.css,
  // [data-advancing]): the step fills, the finished stage folds to its summary line, the next one opens. The save
  // itself has already happened; this only shows it, and nothing waits for it.
  const [shownStage, setShownStage] = useState(current);
  const [advancing, setAdvancing] = useState(0);
  if (shownStage !== current) {
    setShownStage(current);
    setOpen(new Set([current]));
    if (current > shownStage) setAdvancing(Date.now());
  }
  useEffect(() => {
    if (!advancing) return;
    // The person's own advance: focus follows to the next stage (at once), and it's scrolled into view once it's open
    const head = advancedJustNow() ? document.querySelector<HTMLElement>(`#wf-stage-${current} .wf-head`) : null;
    if (head && (!document.activeElement || document.activeElement === document.body || !document.activeElement.isConnected
      || document.activeElement.closest("[inert]"))) head.focus({ preventScroll: true });
    const timer = setTimeout(() => {
      setAdvancing(0);
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      head?.closest("li")?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "nearest" });
    }, tokenMs("--t-advance"));
    return () => clearTimeout(timer);
  }, [advancing]); // eslint-disable-line react-hooks/exhaustive-deps
  const reveal = (stage: number, field?: string) => {
    setOpen((o) => new Set(o).add(stage));
    setFocus({ stage, field, seq: Date.now() });
  };
  const toggle = (no: number) => setOpen((o) => {
    const n = new Set(o);
    if (n.has(no)) n.delete(no); else n.add(no);
    return n;
  });
  const activity = useActivity(p.ID).data;
  // One place to edit: once a proposal has a workflow, fields that belong to a stage are edited there
  const sectionProps = { proposal: p, person, flash, canEdit, showEvaluation, workflowEdits: !isPending(p), reveal };
  // Empty read-only fields are left out (they only make the page longer); "Show all fields" brings them back
  const [showAll, setShowAll] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  return (
    <SfaRankContext.Provider value={ranks}>
    <HideEmptyContext.Provider value={!showAll}>
    <div className="proposal-page" ref={page} data-advancing={advancing ? "" : undefined}>
      {back}
      {/* The title, then anything missing, then the sections: Overview first, then the Workflow */}
      <header className="proposal-head">
        <p className="proposal-eyebrow">#{p.ID}</p>
        <h1>{String(p.Title)}</h1>
      </header>
      {!proposer && <MissingInfo proposal={p} viewer={viewer} reveal={reveal} />}
      <SectionNav page={page} showAll={showAll} onShowAll={setShowAll} />
      {!canSee(person, p, access) && !isSubmitter(person, p) && (
        <Message kind="info">View only: this work isn't in your SFA ({(viewer ?? []).join(", ")}), so you can't change it.</Message>
      )}
      {isFinished(p) && isCoreTeam(person) && <Reopen proposal={p} person={person} flash={flash} />}
      {isArchived(p) && !isFinished(p) && isCoreTeam(person) && <ReturnToIntake proposal={p} person={person} flash={flash} />}
      {isPending(p) && (isCoreTeam(person)
        ? <IntakeReview proposal={p} person={person} flash={flash} onDone={onBack} />
        : <Message kind={isSubmitter(person, p) ? "info" : "warn"}>{PENDING_LABEL}.{isSubmitter(person, p) && " You can still edit it until then."}</Message>)}
      {proposer && !isPending(p) && <Message kind="info">OSDI has taken this work on, so it can no longer be edited.</Message>}
      <Section title="Overview" {...sectionProps} skip={QUICK_INFO} first={["Title", "Description"]}
        order={["Lead Scientist", "GSFC Role", "Partner Organizations"]}
        lead={<QuickInfo proposal={p} person={person} canRank={ranks.sfas.some(ranks.canEditSfa) && !isPending(p)} />} />
      {isPending(p) && (
        <section className="card detail-section workflow-pending" id="workflow" data-nav="Workflow">
          <div className="section-head"><h2>Workflow</h2></div>
          <StageTracker proposal={p} viewer={viewer} onSelect={(no) => reveal(no)} inCard />
        </section>
      )}
      {!isPending(p) && (
        <WorkflowSection proposal={p} person={person} access={access} viewer={viewer} canEdit={canEdit}
          canAdvance={editableGroup(person, p, access) === "evaluation"} activity={activity}
          open={open} toggle={toggle} focus={focus} reveal={reveal} flash={flash}
          tracker={(extra) => <StageTracker proposal={p} viewer={viewer} onSelect={(no) => reveal(no)} inCard extra={extra} />} />
      )}
      <Section title="Scope and Budget" {...sectionProps} />
      {showEvaluation && !isPending(p) && <StrategicSection {...sectionProps} />}
      {showEvaluation && !isPending(p) && <Section title="Status and Outcome" {...sectionProps} />}
      {showEvaluation && !isPending(p) && <Section title="Team and Staffing" {...sectionProps} />}
      <Section title="Intake" {...sectionProps} />
      <FilesSection proposal={p} person={person} access={access} flash={flash} />
      <ActivityLog id={p.ID} onlyBy={proposer ? person : undefined} />
    </div>
    </HideEmptyContext.Provider>
    </SfaRankContext.Provider>
  );
}

const sectionId = (title: string) => "section-" + title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** proposal-page-layout, version B: a slim bar of links to the page's sections, pinned under the top bar while you
 * scroll; the section you're reading is underlined. Every section fits on one line (it wraps rather than scrolls). */
/** The pinned bar under the title: a link to each section on the page (the current one marked as you scroll), and
 *  the switch that shows or hides empty read-only fields. */
function SectionNav({ page, showAll, onShowAll }: { page: React.RefObject<HTMLDivElement>; showAll: boolean; onShowAll: (on: boolean) => void }) {
  const [sections, setSections] = useState<{ id: string; label: string }[]>([]);
  const [active, setActive] = useState<string | null>(null);
  // The sections on the page right now (which ones show depends on the role and the proposal). Re-read after every
  // render on purpose; the equality check stops it from looping.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const found = [...(page.current?.querySelectorAll<HTMLElement>("[data-nav]") ?? [])].map((el) => ({ id: el.id, label: el.dataset.nav ?? "" }));
    setSections((old) => JSON.stringify(old) === JSON.stringify(found) ? old : found);
  });
  // A click marks its section at once and holds it while the page scrolls there (a short section near the bottom may
  // never reach the top, and the scroll passes the sections in between)
  const clicked = useRef<{ id: string; until: number } | null>(null);
  useEffect(() => {
    const onScroll = () => {
      if (clicked.current && Date.now() < clicked.current.until) { setActive(clicked.current.id); return; }
      clicked.current = null;
      // a section counts as "being read" once its top passes just under the pinned bar
      const line = (bar.current?.getBoundingClientRect().bottom ?? 120) + 32;
      let cur: string | null = sections[0]?.id ?? null;
      for (const s of sections) { const el = document.getElementById(s.id); if (el && el.getBoundingClientRect().top <= line) cur = s.id; }
      // at the very bottom the last section may never reach the top: it's the one being read
      if (sections.length && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) cur = sections[sections.length - 1].id;
      setActive(cur);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [sections]);
  // On a phone the bar is one line you swipe: keep the current link in view, and fade the right edge until the end
  const bar = useRef<HTMLElement>(null);
  const [atEnd, setAtEnd] = useState(true);
  useEffect(() => {
    const nav = bar.current;
    if (!nav) return;
    const check = () => setAtEnd(nav.scrollLeft + nav.clientWidth >= nav.scrollWidth - 2);
    check();
    nav.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check);
    return () => { nav.removeEventListener("scroll", check); window.removeEventListener("resize", check); };
  }, [sections]);
  useEffect(() => {
    const nav = bar.current;
    const link = active ? nav?.querySelector<HTMLElement>(`a[href="#${CSS.escape(active)}"]`) : null;
    if (!nav || !link || nav.scrollWidth <= nav.clientWidth) return;
    const left = link.offsetLeft - nav.offsetLeft, right = left + link.offsetWidth;
    if (left < nav.scrollLeft || right > nav.scrollLeft + nav.clientWidth) nav.scrollTo({ left });
  }, [active]);
  return (
    <nav className="section-nav" aria-label="Sections of this work item" ref={bar} data-end={atEnd ? "" : undefined}>
      {sections.map((s) => (
        <a key={s.id} href={`#${s.id}`} className={active === s.id ? "on" : undefined} aria-current={active === s.id ? "true" : undefined}
          onClick={(e) => {
            e.preventDefault();
            clicked.current = { id: s.id, until: Date.now() + 900 };
            setActive(s.id);
            document.getElementById(s.id)?.scrollIntoView({ block: "start" });
          }}>{dashed(s.label)}</a>
      ))}
      <button type="button" className="link-button show-all-fields" aria-pressed={showAll} onClick={() => onShowAll(!showAll)}>
        {showAll ? "Hide Empty Fields" : "Show Empty Fields"}
      </button>
    </nav>
  );
}

function OverBudgetChip({ proposal: p }: { proposal: Proposal }) {
  const over = moneyChange(p["Working Budget"], p["Budget Used to Date"]);
  return (
    <span className="over-budget usa-tag">
      Over budget{over ? ` by ${over.replace(/^\+/, "")}` : ""}
    </span>
  );
}

// --- Where it is in the workflow ----------------------------------------------

/** The numbered row of stages, centred in its box. Done stages are green, the current one yellow; an amber dot marks an
 * earlier stage with items still missing, and stages that don't apply to this work item are greyed out. Each step
 * opens that stage in the Workflow section below. */
function StageTracker({ proposal, viewer, onSelect, inCard = false, extra }: {
  proposal: Proposal; viewer: ViewerSfas; onSelect: (no: number) => void; inCard?: boolean; extra?: ReactNode;
}) {
  const current = stageLabels().indexOf(String(proposal.Stage));
  const finished = isFinished(proposal);
  const archived = ARCHIVED_STATUSES.includes(String(proposal.Status)) && !finished;
  const stages = workflowOf(proposal, viewer);
  const gaps = new Set(earlierGaps(proposal, viewer).map((s) => s.no));
  const Heading = inCard ? "h3" : "h2";
  return (
    <section className={(inCard ? "" : "card ") + "stage-card" + (finished ? " finished" : "")} aria-label="Workflow stage">
      <div className="stage-head">
        <Heading className="stage-heading">
          {finished ? "Finished: " + String(proposal.Outcome)
            : isPending(proposal) ? "Current Stage: Waiting for Intake Review" : "Current Stage: " + dashed(proposal.Stage)}
          {finished && <span className="caption"> ({String(proposal.Status)})</span>}
          {archived && <span className="caption"> (stopped here: {String(proposal.Status)})</span>}
        </Heading>
        {extra}
      </div>
      <ol className={"stage-steps" + (archived ? " stopped" : "")}>
        {stages.map((st, i) => {
          const state = i < current || finished ? "done" : i === current ? (archived ? "stopped" : "current") : st.status === "na" ? "na" : "todo";
          const status = state === "done" ? "done" : state === "current" ? "current stage" : state === "stopped" ? "stopped here"
            : state === "na" ? "not applicable" : "not started";
          return (
            <li key={st.name} className={`stage-step ${state}`} aria-current={state === "current" ? "step" : undefined}>
              <button type="button" className="step" onClick={() => onSelect(i + 1)}>
                <span className="step-num" aria-hidden="true">{state === "done" ? <Icon name="check" size={20} /> : i + 1}</span>
                {/* the name starts with the visible label (WCAG 2.5.3); the rest is for screen readers */}
                <span className="step-name">{st.title}</span>
                <span className="sr-only">: stage {i + 1}, {status}{gaps.has(i + 1) ? ", items still missing" : ""}</span>
                {gaps.has(i + 1) && <span className="gap-flag" aria-hidden="true"><span className="amber-dot" />Items Missing</span>}
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** "Missing Info" above the Overview: every required field still empty in the current stage and earlier ones. Each is a
 * link that opens its stage in the Workflow and puts the cursor in the field. */
function MissingInfo({ proposal: p, viewer, reveal }: {
  proposal: Proposal; viewer: ViewerSfas; reveal: (stage: number, field?: string) => void;
}) {
  if (isPending(p) || p.Status !== "Active") return null;
  const current = workflowOf(p, viewer).find((s) => s.status === "current");
  const items = [...earlierGaps(p, viewer), ...(current ? [current] : [])]
    .flatMap((s) => s.missing.map((f) => ({ stage: s.no, field: f.name })));
  if (!items.length) return null;
  return (
    <div className="missing-banner" role="note" aria-label="Missing information">
      <span className="missing-head"><Icon name="warning" /> Missing Info</span>
      <span className="missing-list">
        {items.map((i) => (
          <button key={i.stage + i.field} type="button" className="missing-item" onClick={() => reveal(i.stage, i.field)}>
            {i.field} <span className="missing-stage">Stage {i.stage}</span>
          </button>
        ))}
      </span>
    </div>
  );
}

// --- The numbers people look for first ----------------------------------------

/** Scrolls to the SFA ranking and puts the cursor in the first rank box this person may set. */
function goToRanking() {
  const input = document.querySelector<HTMLInputElement>(".rank-row .rank-edit input");
  const target = input ?? document.querySelector<HTMLElement>(".rank-panel");
  if (!target) return;
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "center" });
  input?.focus({ preventScroll: true });
}

/** The Priority fact for whoever may rank: the SFA part is a link to the ranking (an empty value stays plain text). */
function PriorityLink({ proposal: p }: { proposal: Proposal }) {
  const osdi = showValue("OSDI Priority", p["OSDI Priority"]);
  const sfa = showValue("SFA Priority", p["SFA Priority"]);
  const none = (v: string) => !v || v === "—";
  return (
    <>{osdi} / <button type="button" className="link-button fact-link" onClick={goToRanking}
      aria-label={`Go to SFA ranking (OSDI ${none(osdi) ? "none" : osdi}, SFA ${none(sfa) ? "none" : sfa})`}>
      {none(sfa) ? "Rank it" : sfa}</button></>
  );
}

/** While a work item waits for intake, these boxes show what the proposer requested */
const REQUESTED_FOR: Record<string, string> = {
  "Working Budget": "Requested Budget", "Budget Source": "Suggested Budget Source",
  "Planned Start": "Requested Start", "Planned Delivery": "Requested Delivery",
};

/** The quick-info boxes at the top of the Overview: each a labelled box with its value underneath, in the order of
 * QUICK_INFO (config.ts), which is where to change them. */
function QuickInfo({ proposal: p, person, canRank }: { proposal: Proposal; person: string; canRank: boolean }) {
  const pending = isPending(p);
  const proposer = isProposer(person);
  const boxes = QUICK_INFO.flatMap((name): [string, ReactNode][] => {
    if (proposer && (name === "Strategic Score" || name === "Priority" || fieldDef(name)?.internal)) return [];
    switch (name) {
      case "Status": return [["Status", <Bubble field="Status" value={p.Status} />]];
      case "SFA": {
        const sfas = asList(p.SFA);
        return [["SFA", sfas.length ? sfas.map((s) => <Bubble key={s} field="SFA" value={s} />) : "—"]];
      }
      case "Work Type": return [["Work Type", p["Work Type"] ? <Bubble field="Work Type" value={p["Work Type"]} /> : "—"]];
      case "Maturity": {
        const scale = ["TRL", "CML"].find((n) => appliesTo(fieldDef(n)!, p));
        return scale ? [[scale, p[scale] ? `${String(p[scale])} of 9` : "—"]] : [];
      }
      case "Strategic Score": return pending ? [] : [["Strategic Score", <ScoreChip proposal={p} long />]];
      case "Priority":
        return pending ? [] : [["Priority (OSDI / SFA)", canRank ? <PriorityLink proposal={p} />
          : `${showValue("OSDI Priority", p["OSDI Priority"])} / ${showValue("SFA Priority", p["SFA Priority"])}`]];
      case "Principal Investigator": return [["Principal Investigator", showValue(name, p[name])]];
      case "Date Entered": return [["Submitted", showValue(name, p[name])]];
    }
    if (pending && REQUESTED_FOR[name]) return [[REQUESTED_FOR[name], showValue(REQUESTED_FOR[name], p[REQUESTED_FOR[name]])]];
    if (name === "Working Budget" && isOverBudget(p)) {
      return [[name, <>{showValue(name, p[name])} <OverBudgetChip proposal={p} /></>]];
    }
    return [[name, showValue(name, p[name])]];
  });
  return (
    <div className="qi-grid" aria-label="Quick info">
      {boxes.map(([label, value]) => (
        <div key={label} className="qi-box">
          <div className="qi-label">{label}</div>
          <div className="qi-value">{value}</div>
        </div>
      ))}
    </div>
  );
}

// --- A section of fields, with its own Edit / Save --------------------------------

function useSectionEditor(proposal: Proposal, fields: Field[], canEdit: (f: Field) => boolean, flash: (m: string) => void,
  person: string) {
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState<FormValues>(() => initialValues(fields, proposal));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Someone else changed it while we weren't editing: show their values next time we edit
  useEffect(() => { if (!editing) setValues(initialValues(fields, proposal)); }, [proposal, editing]); // eslint-disable-line react-hooks/exhaustive-deps
  async function save() {
    setSaving(true);
    try {
      const next: Record<string, Value> = Object.fromEntries(fields.filter(canEdit).map((f) => [f.name, cleanValue(f, values[f.name] ?? "")]));
      // A new work type re-applies the TRL/CML rule: the scale that no longer applies is cleared (the log keeps the old value)
      const newType = "Work Type" in next && next["Work Type"] !== proposal["Work Type"] ? next["Work Type"] : null;
      if (newType) {
        for (const [name, empty] of Object.entries(maturityCleanup(newType))) if (proposal[name]) next[name] = empty;
      }
      const changed = await saveProposal(proposal, next, person);
      let message = changed.length ? "Saved: " + changed.join(", ") + "." : "No changes to save.";
      if (changed.includes("Status")) {
        message += ARCHIVED_STATUSES.includes(String(next.Status)) ? ` It moved to ${closedHome(String(next.Status))}.` : " It moved back to the Work Tracker.";
      }
      if (newType && changed.includes("Work Type")) {
        const scale = ["TRL", "CML"].find((n) => appliesTo(fieldDef(n)!, { "Work Type": newType }));
        const cleared = changed.filter((n) => n === "TRL" || n === "CML");
        if (cleared.length) message += ` ${cleared.join(" and ")} no longer applies and was cleared.`;
        message += scale ? ` Set the ${scale} in Scope and Budget.` : " This work type has no maturity scale.";
        const view = workTypeViewChange(proposal["Work Type"], newType, true);
        if (view) message += " " + view;
      }
      flash(message);
      setError(null);
      setEditing(false);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  }
  const cancel = () => { setEditing(false); setError(null); };
  return { editing, setEditing, values, setValues, error, saving, save, cancel, editable: fields.some(canEdit) };
}

function SectionShell({ title, editor, children, extraHead }: {
  title: string; editor: ReturnType<typeof useSectionEditor>; children: ReactNode; extraHead?: ReactNode;
}) {
  return (
    <section className="card detail-section" id={sectionId(title)} data-nav={title}>
      <div className="section-head">
        <h2>{title}</h2>
        {extraHead}
        {editor.editable && !editor.editing && (
          <button className="btn-tertiary usa-button usa-button--unstyled" onClick={() => editor.setEditing(true)}><Icon name="edit" /> Edit</button>
        )}
      </div>
      {children}
      {editor.editing && (
        <div className="section-actions">
          {editor.error && <Message kind="error">{editor.error}</Message>}
          <button className="btn primary usa-button" disabled={editor.saving} onClick={editor.save}><SaveLabel phase={editor.saving ? "saving" : "idle"}>Save changes</SaveLabel></button>
          <button className="btn-tertiary usa-button usa-button--unstyled" onClick={editor.cancel}>Cancel</button>
        </div>
      )}
    </section>
  );
}

interface SectionProps {
  proposal: Proposal; person: string; flash: (m: string) => void; canEdit: (f: Field) => boolean; showEvaluation: boolean;
  workflowEdits: boolean; reveal: (stage: number, field?: string) => void;
}

/** In a section card, a field that belongs to a workflow stage is edited in the Workflow: show a link there. */
function workflowLink(f: Field, canEdit: (f: Field) => boolean, reveal: SectionProps["reveal"], on: boolean): ReactNode {
  const stage = on ? stageOfField(f.name) : null;
  if (!stage || !canEdit(f)) return null;
  return (
    <button type="button" className="link-button wf-link" onClick={() => reveal(stage, f.name)}
      aria-label={`Edit ${f.name} in Workflow, stage ${stage}`}>
      Stage {stage} ›
    </button>
  );
}
/** The fields a section card edits itself (the stage ones go through the Workflow once there is one). */
const cardEditable = (canEdit: (f: Field) => boolean, on: boolean) => (f: Field) => canEdit(f) && !(on && stageOfField(f.name));

/** The fields of one section that apply to this proposal and that this person may see
 * (a section can mix proposer and OSDI fields; proposers don't see OSDI's internal review data). */
function sectionFields(title: string, proposal: Proposal, showEvaluation: boolean, person: string): Field[] {
  return fieldsIn(null, title, proposal)
    .filter((f) => (showEvaluation || f.group !== "evaluation") && canViewField(person, f));
}

const COMPARED = new Set(BUDGET_PAIRS.flatMap((b) => [b.requested, b.working, b.approved ?? ""]));

function Section({ title, proposal, person, flash, canEdit: canEditAny, showEvaluation, workflowEdits, reveal, lead, skip = [], first = [], order = [] }: SectionProps & {
  title: string; lead?: ReactNode;   // lead: shown near the top (read view)
  skip?: string[];    // fields the lead already shows
  first?: string[];   // fields shown above the lead, in this order
  order?: string[];   // the rest: these first, in this order, then the others
}) {
  const fields = sectionFields(title, proposal, showEvaluation, person);
  const canEdit = cardEditable(canEditAny, workflowEdits);
  const editor = useSectionEditor(proposal, fields, canEdit, flash, person);
  // In read view, Status and Outcome leaves out what the header tags and the tracker already show (Show all fields brings them back)
  const trimmed = useContext(HideEmptyContext) && title === "Status and Outcome";
  const link = (f: Field) => workflowLink(f, canEditAny, reveal, workflowEdits);
  if (!fields.length) return null;
  const budget = title === "Scope and Budget";
  // Scope and Budget shows requested | working | approved side by side; the grid below has the rest
  const rest = (budget && !editor.editing ? fields.filter((f) => !COMPARED.has(f.name)) : fields)
    .filter((f) => !trimmed || !["SFA", "Status", "Stage"].includes(f.name))
    .filter((f) => editor.editing || !skip.includes(f.name));
  const top = first.map((n) => rest.find((f) => f.name === n)).filter((f): f is Field => !!f);
  const rank = (f: Field) => (order.includes(f.name) ? order.indexOf(f.name) : order.length);
  const others = rest.filter((f) => f.name !== "Approved At Stage" && !first.includes(f.name))
    .map((f, i) => ({ f, i })).sort((a, b) => rank(a.f) - rank(b.f) || a.i - b.i).map(({ f }) => f);
  const typeWarning = editor.editing && fields.some((f) => f.name === "Work Type")
    ? workTypeChangeWarning(proposal["Work Type"], cleanValue(fieldDef("Work Type")!, editor.values["Work Type"] ?? "")) : null;
  return (
    <SectionShell title={title} editor={editor}>
      {typeWarning && <Message kind="warn">{typeWarning}</Message>}
      {!editor.editing && top.length > 0 && <ShowFields fields={top} record={proposal} action={link} />}
      {lead && !editor.editing && lead}
      {budget && !editor.editing && <BudgetComparison proposal={proposal} />}
      {editor.editing
        ? <FormInputs fields={fields.filter((f) => f.group !== "system" && canEdit(f))} values={editor.values} setValues={editor.setValues} canEdit={canEdit} />
        : <ShowFields fields={others} record={proposal} action={link} />}
    </SectionShell>
  );
}

/** Shown while someone is changing the work type: who'll gain or lose sight of it, and what happens to TRL/CML. */
function workTypeChangeWarning(from: Value, to: Value): string | null {
  if (!to || from === to) return null;
  const scaleOf = (t: Value) => ["TRL", "CML"].find((n) => appliesTo(fieldDef(n)!, { "Work Type": t })) ?? null;
  const before = scaleOf(from), after = scaleOf(to);
  const scale = before === after ? "" : after
    ? ` It uses ${after} instead of ${before ?? "no maturity scale"}${before ? `; the ${before} value will be cleared` : ""}.`
    : ` It has no maturity scale; the ${before} value will be cleared.`;
  return (workTypeViewChange(from, to) ?? "Changing Work Type doesn't change who can see this work item.") + scale;
}

/** Requested (the proposer's) | Working or Planned (OSDI's) | Approved, with how far the working values moved. */
function BudgetComparison({ proposal: p }: { proposal: Proposal }) {
  const pending = isPending(p);
  return (
    <div className="compare-wrap" tabIndex={0} role="region" aria-label="Budget comparison">{/* scrolls on its own when zoomed or narrow (break-ui #4); focusable so keyboards can scroll it */}
    <table className="compare usa-table usa-table--borderless usa-table--compact">
      <thead>
        <tr><th><span className="sr-only">Budget</span></th>
          <th>Requested <span className="caption">(proposer)</span></th>
          <th>Working / Planned <span className="caption">(OSDI)</span></th>
          <th>Change from requested</th>
          <th>Approved</th></tr>
      </thead>
      <tbody>
        {BUDGET_PAIRS.map((b) => {
          const change = pending ? null
            : b.label === "Budget" ? moneyChange(p[b.requested], p[b.working]) : dateChange(p[b.requested], p[b.working]);
          const up = change && change.startsWith("+") || change?.includes("later");
          return (
            <tr key={b.label}>
              <th scope="row">{b.label}</th>
              <td>{showValue(b.requested, p[b.requested])}</td>
              <td>{pending ? <span className="caption">set at intake</span> : showValue(b.working, p[b.working])}</td>
              <td className={change && change !== "no change" && change !== "same date" ? (up ? "delta up" : "delta down") : "delta"}>
                {change ?? "—"}
              </td>
              <td>{b.approved
                ? (p[b.approved] !== null && p[b.approved] !== undefined
                  ? <>{showValue(b.approved, p[b.approved])}{p["Approved At Stage"] && <div className="caption">at {dashed(p["Approved At Stage"])}</div>}</>
                  : <span className="caption">not yet approved</span>)
                : ""}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
    </div>
  );
}

// --- Strategic importance: priorities and Dave's scorecard -------------------------

function StrategicSection({ proposal, person, flash, canEdit: canEditAny, showEvaluation, workflowEdits, reveal }: SectionProps) {
  const canEdit = cardEditable(canEditAny, workflowEdits);
  const link = (f: Field) => workflowLink(f, canEditAny, reveal, workflowEdits);
  const all = sectionFields("Strategic Importance", proposal, showEvaluation, person).filter((f) => f.type !== "sfaRank");
  const plain = all.filter((f) => f.type !== "score");
  const ranked = showEvaluation && !isProposer(person) && sectionFields("Strategic Importance", proposal, showEvaluation, person)
    .some((f) => f.type === "sfaRank");
  const editor = useSectionEditor(proposal, all, canEdit, flash, person);
  const canScore = all.some((f) => f.type === "score" && canEdit(f));
  const working = editor.editing
    ? { ...proposal, ...Object.fromEntries(all.map((f) => [f.name, cleanValue(f, editor.values[f.name] ?? "")])) }
    : proposal;
  const showScorecard = all.some((f) => f.type === "score"); // internal: proposers don't see it
  const hideEmpty = useContext(HideEmptyContext);
  // The scorecard folds to its summary line (score + domain averages); it opens itself while the section is in Edit
  const [cardOpen, setCardOpen] = useState(false);
  const scorecardOpen = cardOpen || editor.editing;
  const domainAverage = (domain: string) => {
    const scores = SCORE_CRITERIA.filter((c) => c.domain === domain).map((c) => Number(working[scoreField(c.key)]) || 0).filter((n) => n > 0);
    return scores.length ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1) : "—";
  };
  if (!all.length) return null;
  const blank = (v: Value | undefined) => v === null || v === undefined || (typeof v === "string" && !v.trim()) || (Array.isArray(v) && !v.length);
  const nothing = !ranked && !showScorecard && !editor.editing && hideEmpty && plain.every((f) => blank(proposal[f.name]));
  return (
    <SectionShell title="Strategic Importance" editor={editor}>
      {nothing && <p className="caption">Nothing here yet.</p>}
      {ranked && <SfaRanking proposal={proposal} person={person} flash={flash} />}
      {editor.editing
        ? <FormInputs fields={plain.filter(canEdit)} values={editor.values} setValues={editor.setValues} canEdit={canEdit} />
        : <ShowFields fields={plain} record={proposal} action={link} />}
      {showScorecard && <>
      <h3 className="sub-head">HITS Scorecard</h3>
      <div className="score-summary">
        <ScoreChip proposal={working} long />
        {SCORE_DOMAINS.map((d) => (
          <span key={d.name} className="domain-average" title={d.question}>
            {d.name.replace(/^[A-Z] - /, "")} <b className="tnum">{domainAverage(d.name)}</b>
          </span>
        ))}
        {!editor.editing && (
          <button type="button" className="link-button score-toggle" aria-expanded={scorecardOpen} aria-controls="scorecard"
            onClick={() => setCardOpen(!cardOpen)}>
            {scorecardOpen ? "Hide Scorecard" : `Show Scorecard (${SCORE_CRITERIA.length} criteria)`}
          </button>
        )}
      </div>
      <Expand open={scorecardOpen}>
      <div id="scorecard">
      <p className="caption score-legend">
        <span className="legend-inline"><i style={{ background: scoreTone(4).solid }} />4 and up</span>
        <span className="legend-inline"><i style={{ background: scoreTone(3).solid }} />3 to 4</span>
        <span className="legend-inline"><i style={{ background: scoreTone(1).solid }} />under 3</span>
      </p>
      {SCORE_DOMAINS.map((domain) => (
        <div key={domain.name} className="score-domain">
          <div className="domain-head"><b>{domain.name}</b> <span className="caption">{domain.question}</span></div>
          {SCORE_CRITERIA.filter((c) => c.domain === domain.name).map((c) => {
            const name = scoreField(c.key);
            const raw = editor.editing ? editor.values[name] : proposal[name];
            const n = Number(raw) || 0;
            return (
              <div key={c.key} className="criterion">
                <div className="criterion-name"><b>{c.key}</b> {c.name}<div className="caption">{c.question}</div></div>
                <div className="criterion-score">
                  {editor.editing && canScore ? (
                    <div className="score-buttons" role="radiogroup" aria-label={`${c.key} ${c.name}`}>
                      {[1, 2, 3, 4, 5].map((v) => (
                        <button key={v} type="button" role="radio" aria-checked={n === v} className={n === v ? "on" : ""}
                          title={c.anchors[5 - v]}
                          onClick={() => editor.setValues({ ...editor.values, [name]: n === v ? "" : String(v) })}>{v}</button>
                      ))}
                    </div>
                  ) : (
                    <div className="score-dots" aria-label={n ? `${n} of 5` : "Not scored"}>
                      {[1, 2, 3, 4, 5].map((v) => <i key={v} className={v <= n ? "on" : ""} style={v <= n ? { background: scoreTone(n).solid } : undefined} />)}
                      <b>{n || "—"}</b>
                    </div>
                  )}
                  <div className="anchor">{n ? c.anchors[5 - n] : "Not scored yet"}</div>
                </div>
              </div>
            );
          })}
        </div>
      ))}
      </div>
      </Expand>
      </>}
    </SectionShell>
  );
}

// --- SFA Priority: each SFA's ranking ---------------------------------------------------

/** "Ranked #2 of 15 in HITS", one line per SFA the proposal is tagged to, with Set rank / Remove for whoever ranks
 * that SFA (its manager, or the core team). A rank that's taken moves the others down: it asks first. */
function SfaRanking({ proposal: p, person, flash }: { proposal: Proposal; person: string; flash: Flash }) {
  const sfas = asList(p.SFA);
  if (!sfas.length || isPending(p)) return null;
  return (
    <div className="rank-panel" data-field="SFA Priority">
      <div className="f-label">SFA Priority</div>
      {sfas.map((sfa) => <RankRow key={sfa} proposal={p} sfa={sfa} person={person} flash={flash} />)}
    </div>
  );
}

function RankRow({ proposal: p, sfa, person, flash }: { proposal: Proposal; sfa: string; person: string; flash: Flash }) {
  const { canEditSfa } = useContext(SfaRankContext);
  const active = p.Status === "Active";
  const info = useSfaRanks(sfa, active);
  const rank = sfaValue(p["SFA Priority"], sfa);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const others = (info.data?.ranked ?? []).filter((r) => r.id !== p.ID);
  const max = others.length + 1;
  const editable = active && canEditSfa(sfa);
  /** Which way a change moves the others ("down" when it takes a place, "up" when it gives one back) */
  const direction = (target: number | null) => (target !== null && (rank === null || target < rank) ? "down" : "up");
  /** A change that moves others applies at once, with Undo in its note: Undo sets this proposal's old rank again
   * through the same database function, which moves every other proposal back to where it was. */
  async function apply(target: number | null) {
    setBusy(true);
    const was = rank;
    try {
      const moved = await setSfaRank(p, sfa, target, person);   // one atomic move in the database
      const what = target === null ? `Taken out of the ${sfa} ranking` : `Ranked #${target} in ${sfa}`;
      const others = moved ? `; ${moved} other${moved === 1 ? "" : "s"} moved ${direction(target)}` : "";
      flash(`${what}${others}.`, "ok", moved ? {
        undo: () => {
          setSfaRank(p, sfa, was, person)
            .then(() => flash(`Undone: ${was === null ? `not ranked in ${sfa}` : `#${was} in ${sfa}`} again, and the others are back where they were.`))
            .catch((e) => flash(`Couldn't undo the ranking: ${errorText(e)}`, "error"));
        },
      } : undefined);
      setValue(""); setError(null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  function ask(target: number | null) {
    if (target !== null && (!Number.isInteger(target) || target < 1 || target > max)) {
      setError(`Pick a rank from 1 to ${max} in ${sfa}.`);
      return;
    }
    apply(target);
  }
  const of = info.data ? ` of ${info.data.active}` : "";
  return (
    <div className="rank-row" data-sfa={sfa}>
      <div className="rank-text">
        <Bubble field="SFA" value={sfa} />
        {rank !== null ? <b>Ranked #{rank}{of} in {sfa}</b> : <span>Not ranked in {sfa}{info.data ? ` (${info.data.ranked.length}${of} ranked)` : ""}</span>}
        {!active && <span className="caption">· only active work is ranked</span>}
      </div>
      {editable && (
        <form className="rank-edit" onSubmit={(e) => { e.preventDefault(); ask(Number(value)); }}>
          <label className="sr-only" htmlFor={`rank-${sfa}`}>New rank in {sfa}</label>
          <input className="usa-input" id={`rank-${sfa}`} type="number" min={1} max={max} step={1} inputMode="numeric" placeholder={`1–${max}`}
            value={value} onChange={(e) => setValue(e.target.value)} aria-label={`Rank in ${sfa}`} />
          <button type="submit" className="btn-tertiary usa-button usa-button--unstyled" disabled={busy || !value}>Set Rank</button>
          {rank !== null && <button type="button" className="btn-tertiary usa-button usa-button--unstyled" disabled={busy} onClick={() => ask(null)}>Remove Rank</button>}
        </form>
      )}
      {error && <Message kind="error">{error}</Message>}
    </div>
  );
}

// --- The core team's intake decision ------------------------------------------------

function IntakeReview({ proposal, person, flash, onDone }: {
  proposal: Proposal; person: string; flash: (m: string) => void; onDone: () => void;
}) {
  const suggested = String(proposal["Suggested SFA"] ?? "");
  const [sfas, setSfas] = useState<string[]>(SFAS.includes(suggested) ? [suggested] : []);
  const [notes, setNotes] = useState("");
  const [declineAs, setDeclineAs] = useState<"Rejected" | "Future Potential">("Rejected");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);   // denying asks first (it can't be undone with one press)
  const denyRef = useRef<HTMLButtonElement>(null);
  function askDeny() {
    if (!reason.trim()) { setError("Please give an Archive Reason (it's shown with the work item)."); return; }
    setError(null);
    setConfirming(true);
  }
  async function decide(accept: boolean) {
    setBusy(true);
    try {
      await decideIntake(proposal, person, accept ? { accept, sfas, notes } : { accept, status: declineAs, reason, notes });
      flash(accept
        ? `Accepted “${proposal.Title}” and delegated it to ${sfas.join(" and ")}. It's now on the Dashboard and in the Work Tracker.`
        : `Denied “${proposal.Title}” as ${declineAs}. It's in ${closedHome(declineAs)}.`);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }
  return (
    <section className="card intake-review">
      <div className="section-head"><h2><Icon name="inbox" /> Intake Review</h2></div>
      <p className="caption">Suggested SFA: <b>{suggested || "none"}</b></p>
      <div className="intake-columns">
        <div>
          <h3 className="decide-head">Accept</h3>
          <div className="input-label">Delegate to SFA(s) *</div>
          <Pills field="SFA" options={SFAS} picked={sfas} onChange={setSfas} />
          <label className="input-box intake-note">
            <span className="input-label">Intake Notes (why it was accepted)</span>
            <textarea className="usa-textarea" rows={2} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
          <button className="btn primary usa-button" disabled={busy || !sfas.length} onClick={() => decide(true)}>
            <Icon name="check" /> Accept &amp; delegate to {sfas.length ? sfas.join(" + ") : "SFA"}
          </button>
        </div>
        <div className="decline">
          <h3 className="decide-head">Or Deny</h3>
          <div className="grid2">
            <label className="input-box">
              <span className="input-label">Deny As</span>
              <select className="usa-select" value={declineAs} onChange={(e) => { setDeclineAs(e.target.value as typeof declineAs); setConfirming(false); }}>
                <option value="Rejected">Rejected</option>
                <option value="Future Potential">Future Potential (Idea Bank)</option>
              </select>
            </label>
            <label className="input-box">
              <span className="input-label">Archive Reason *</span>
              <input className="usa-input" type="text" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
          </div>
          <button ref={denyRef} className="btn danger usa-button usa-button--outline" disabled={busy} onClick={askDeny}>Deny</button>
          {confirming && (
            <InlineConfirm danger busy={busy} returnTo={denyRef} confirmLabel={`Deny as ${declineAs}`}
              title={<>Deny “{String(proposal.Title)}” as {declineAs}? It goes to {closedHome(declineAs)}.</>}
              onCancel={() => setConfirming(false)} onConfirm={() => decide(false)}>
              It won't reach the Dashboard, the Work Tracker or the SFAs. The Core Team can bring it back later with Return to Intake.
            </InlineConfirm>
          )}
        </div>
      </div>
      {error && <Message kind="error">{error}</Message>}
    </section>
  );
}

// --- Reopening a finished proposal (core team) -------------------------------------------

function Reopen({ proposal, person, flash }: { proposal: Proposal; person: string; flash: (m: string) => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try {
      await reopenProposal(proposal, person, reason);
      flash(`Reopened “${proposal.Title}”: it's Active at its last stage again, waiting for a new Outcome.`);
      setReason("");
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card return-intake">
      <div><b>Finished: {String(proposal.Outcome)}</b> <span className="caption">· {String(proposal.Status)}</span></div>
      <div className="return-row">
        <input className="usa-input" type="text" maxLength={500} placeholder="Why it's being reopened *" value={reason}
          aria-label="Reason for reopening" onChange={(e) => setReason(e.target.value)} />
        <button className="btn primary usa-button" disabled={busy || !reason.trim()} onClick={go}><Icon name="restart" /> Reopen</button>
      </div>
      {error && <Message kind="error">{error}</Message>}
    </section>
  );
}

// --- Bringing an archived proposal back (core team) -------------------------------------

function ReturnToIntake({ proposal, person, flash }: { proposal: Proposal; person: string; flash: (m: string) => void }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try {
      await returnToIntake(proposal, person, note);
      flash(`Returned “${proposal.Title}” to Intake for another review.`);
      setNote("");
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card return-intake">
      <div>
        <b>{proposal.Status === "Future Potential" ? "In the Idea Bank as Future Potential" : `Closed as ${String(proposal.Status)}`}</b>
        {proposal["Archive Reason"] && <span className="caption"> · {String(proposal["Archive Reason"])}</span>}
      </div>
      <div className="return-row">
        <input className="usa-input" type="text" maxLength={500} placeholder="Why it's coming back (optional)" value={note}
          aria-label="Note for returning to Intake" onChange={(e) => setNote(e.target.value)} />
        <button className="btn primary usa-button" disabled={busy} onClick={go}><Icon name="inbox" /> Return to Intake</button>
      </div>
      {error && <Message kind="error">{error}</Message>}
    </section>
  );
}

// --- Activity Log ---------------------------------------------------------------------

/** A note as people read it. Old ranking notes were written "(2 other proposals moved)"; they read in today's words.
 * The stored row is never rewritten, and notes people typed are shown as written. */
const noteText = (a: Activity) => a.action === "ranked"
  ? (a.note ?? "").replace(/(\d+) other proposal(s?) moved/, (_m, n: string, s: string) => `${n} other work item${s} moved`) : a.note;

const ACTION_LABELS: Record<Activity["action"], string> = {
  submitted: "Submitted", edited: "Edited", intake_accepted: "Accepted at intake", intake_denied: "Denied at intake",
  returned_to_intake: "Returned to Intake", stage_advanced: "Advanced to the next stage", gate_deferred: "Gate deferred",
  gate_rejected: "Rejected at the gate", sent_back: "Sent back to an earlier stage", completed: "Finished",
  reopened: "Reopened", ranked: "SFA ranking changed", rank_shifted: "Moved in the SFA ranking",
  rank_released: "SFA ranking places released", stage_renamed: "Stage renamed in workflow update", file_added: "File or link added",
  file_removed: "File or link removed", gate_archived: "Closed at a decision",
};

function shortValue(field: string, value: Value): string {
  const text = field === "Status" ? statusLabel(value) || "—" : showValue(field, value);
  return text.length > 120 ? text.slice(0, 117) + "…" : text;
}

const ACTIVITY_SHOWN = 10;   // the newest ten; "Show all (n)" for the rest

/** `onlyBy`: show just this person's own entries (proposers don't see OSDI's internal activity). */
function ActivityLog({ id, onlyBy }: { id: number; onlyBy?: string }) {
  const activity = useActivity(id);
  const entries = activity.data?.filter((a) => !onlyBy || a.actor === onlyBy);
  const [all, setAll] = useState(false);
  const shown = entries && !all ? entries.slice(0, ACTIVITY_SHOWN) : entries;
  return (
    <section className="card detail-section" id="activity-log" data-nav="Activity Log">
      <div className="section-head"><h2>Activity Log</h2>{onlyBy && <span className="caption">your own activity</span>}</div>
      {activity.error ? <LoadError error={activity.error} />
        : !entries ? <p className="caption">Loading…</p>
          : !entries.length ? <p className="caption">No activity recorded yet.</p> : (
            <ol className="activity">
              {shown!.map((a) => (
                <li key={a.id}>
                  <div className="activity-head">
                    <b>{ACTION_LABELS[a.action] ?? a.action}</b>
                    <span className="caption">
                      {a.actor ?? "Someone"} · {new Date(a.at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}
                    </span>
                  </div>
                  {a.changes && Object.keys(a.changes).length > 0 && (
                    <ul className="activity-changes">
                      {Object.entries(a.changes).map(([field, c]) => (
                        <li key={field} title={`${field}: ${shortValue(field, c.from)} → ${shortValue(field, c.to)}`}>
                          <span className="f-label">{field}</span> {shortValue(field, c.from)} <span aria-label="changed to">→</span> <b>{shortValue(field, c.to)}</b>
                        </li>
                      ))}
                    </ul>
                  )}
                  {a.note && <div className="activity-note">“{noteText(a)}”</div>}
                </li>
              ))}
            </ol>
          )}
      {entries && entries.length > ACTIVITY_SHOWN && (
        <button type="button" className="link-button activity-more" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? `Show the ${ACTIVITY_SHOWN} newest` : `Show all (${entries.length})`}
        </button>
      )}
    </section>
  );
}

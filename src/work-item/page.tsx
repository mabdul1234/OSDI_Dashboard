// THE WORK ITEM PAGE: loads the work item, checks the person may see it, and lays the page out:
// title, Missing Info, section tabs, the intake/reopen/return actions, then the sections in order.
import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { APP_TITLE, PENDING_LABEL, PEOPLE, PROPOSERS_SEE_EVALUATION, QUICK_INFO } from "../config";
import { HideEmptyContext, Icon, Message, SfaRankContext, editTest } from "../components";
import {
  Access, Proposal, asList, canSee, canView, isSubmitter, editableGroup, isArchived, isCoreTeam, isEvaluator,
  isFinished, isPending, isProposer, dashed,
} from "../logic";
import { useAccess, useActivity, useProposal } from "../store";
import { LoadError, PageProps } from "../pages";
import { Focus, WorkflowSection, advancedJustNow } from "./workflow";
import { tokenMs } from "../motion";
import { FilesSection } from "../files";
import { stageNumber, viewerSfas } from "../workflow-rules";
import { IntakeReview, Reopen, ReturnToIntake } from "./actions";
import { ActivityLog } from "./activity";
import { Section } from "./sections";
import { StrategicSection } from "./strategic";
import { MissingInfo, QuickInfo, StageTracker } from "./top";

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
  // Empty read-only fields are left out (they only make the page longer); "Show Empty Fields" brings them back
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
      {!proposer && <MissingInfo proposal={p} viewer={viewer} reveal={reveal} core={isCoreTeam(person)} />}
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

export const sectionId = (title: string) => "section-" + title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** A slim bar of links to the page's sections, pinned under the top bar while you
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
      const line = (parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 120) + 16;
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

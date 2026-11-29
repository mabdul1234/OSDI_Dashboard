// The top of a work item page: the Missing Info banner, the Overview's quick-info boxes (QUICK_INFO in config.ts),
// and the stage tracker (the numbered row of stages).
import { ReactNode } from "react";
import { ARCHIVED_STATUSES, QUICK_INFO } from "../config";
import { Bubble, Icon, ScoreChip } from "../components";
import {
  Proposal, appliesTo, asList, fieldDef, isFinished, isOverBudget, isPending, isProposer, moneyChange, showValue,
  dashed,
} from "../logic";
import { ViewerSfas, earlierGaps, stageLabels, workflowOf } from "../workflow-rules";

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
export function StageTracker({ proposal, viewer, onSelect, inCard = false, extra }: {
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
export function MissingInfo({ proposal: p, viewer, reveal, core }: {
  proposal: Proposal; viewer: ViewerSfas; reveal: (stage: number, field?: string) => void; core: boolean;
}) {
  if (isPending(p) || p.Status !== "Active") return null;
  const current = workflowOf(p, viewer).find((s) => s.status === "current");
  const items = [...earlierGaps(p, viewer), ...(current ? [current] : [])]
    .flatMap((s) => s.missing.filter((f) => !f.coreOnly || core).map((f) => ({ stage: s.no, field: f.name })));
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
export function QuickInfo({ proposal: p, person, canRank }: { proposal: Proposal; person: string; canRank: boolean }) {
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

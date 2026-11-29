// The field sections of a work item page (Overview, Scope and Budget, Status and Outcome, Team and Staffing, Intake):
// each shows its fields as boxes and has its own Edit / Save. Fields that belong to a workflow stage are edited there.
import { ReactNode, useContext, useEffect, useState } from "react";
import { ARCHIVED_STATUSES, BUDGET_PAIRS, Field } from "../config";
import {
  FormInputs, FormValues, HideEmptyContext, Icon, Message, SaveLabel, ShowFields, initialValues,
} from "../components";
import {
  Proposal, Value, appliesTo, canViewField, cleanValue, dateChange, fieldDef, fieldsIn, isPending, maturityCleanup,
  moneyChange, showValue, workTypeViewChange, dashed, closedHome,
} from "../logic";
import { saveProposal } from "../store";
import { errorText } from "../pages";
import { stageOfField } from "../workflow-rules";
import { sectionId } from "./page";

// --- A section of fields, with its own Edit / Save --------------------------------

export function useSectionEditor(proposal: Proposal, fields: Field[], canEdit: (f: Field) => boolean, flash: (m: string) => void,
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

export function SectionShell({ title, editor, children, extraHead }: {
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
          <button className="btn primary usa-button" disabled={editor.saving} onClick={editor.save}><SaveLabel phase={editor.saving ? "saving" : "idle"}>Save Changes</SaveLabel></button>
          <button className="btn-tertiary usa-button usa-button--unstyled" onClick={editor.cancel}>Cancel</button>
        </div>
      )}
    </section>
  );
}

export interface SectionProps {
  proposal: Proposal; person: string; flash: (m: string) => void; canEdit: (f: Field) => boolean; showEvaluation: boolean;
  workflowEdits: boolean; reveal: (stage: number, field?: string) => void;
}

/** In a section card, a field that belongs to a workflow stage is edited in the Workflow: show a link there. */
export function workflowLink(f: Field, canEdit: (f: Field) => boolean, reveal: SectionProps["reveal"], on: boolean): ReactNode {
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
export const cardEditable = (canEdit: (f: Field) => boolean, on: boolean) => (f: Field) => canEdit(f) && !(on && stageOfField(f.name));

/** The fields of one section that apply to this proposal and that this person may see
 * (a section can mix proposer and OSDI fields; proposers don't see OSDI's internal review data). */
export function sectionFields(title: string, proposal: Proposal, showEvaluation: boolean, person: string): Field[] {
  return fieldsIn(null, title, proposal)
    .filter((f) => (showEvaluation || f.group !== "evaluation") && canViewField(person, f));
}

const COMPARED = new Set(BUDGET_PAIRS.flatMap((b) => [b.requested, b.working, b.approved ?? ""]));

export function Section({ title, proposal, person, flash, canEdit: canEditAny, showEvaluation, workflowEdits, reveal, lead, skip = [], first = [], order = [] }: SectionProps & {
  title: string; lead?: ReactNode;   // lead: shown near the top (read view)
  skip?: string[];    // fields the lead already shows
  first?: string[];   // fields shown above the lead, in this order
  order?: string[];   // the rest: these first, in this order, then the others
}) {
  const fields = sectionFields(title, proposal, showEvaluation, person);
  const canEdit = cardEditable(canEditAny, workflowEdits);
  const editor = useSectionEditor(proposal, fields, canEdit, flash, person);
  // In read view, Status and Outcome leaves out what the header tags and the tracker already show (Show Empty Fields brings them back)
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

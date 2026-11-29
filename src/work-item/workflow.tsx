// THE WORKFLOW SECTION on a proposal page: every stage in order, what each needs, and one clear next action.
// Nothing is locked: any stage can be opened and filled in at any time. Only the Stage itself moves in order
// (one step forward with "Save & advance", or back with "Send back"), and the database enforces that.
import { ReactNode, useEffect, useRef, useState } from "react";
import { EVALUATION_CHOICES, Field, GATE_APPROVALS, GATE_CHOICES, OTHER_OUTCOME } from "../config";
import { FormInputs, FormValues, Icon, InlineConfirm, Message, SaveLabel, ShowFields, initialValues } from "../components";
import { Access, Proposal, Value, cleanValue, closedHome, formatDate, isCoreTeam, isFinished, isProposer, dashed } from "../logic";
/** A date ("2026-06-06") or a timestamp as people read it ("Jun 6, 2026"), kept on one line. */
const whenText = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? formatDate(v) : localDate(v)).replace(/ /g, "\u00a0");
/** A timestamp as a date in the viewer's own time zone ("Nov 11, 2026"). */
const localDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }).replace(/ /g, "\u00a0");
import { Activity, advanceStage, saveProposal, sendBackStage } from "../store";
import {
  StageInfo, ViewerSfas, canSendBack, earlierGaps, fieldFilled, isFilled, nextStage, stageFields, stageNumber, workflowOf,
} from "../workflow-rules";
import { errorText } from "../pages";
import { Expand } from "../motion";

const STATUS_TEXT = { done: "Done", current: "Current Stage", upcoming: "Upcoming", na: "Not Applicable" };
const STATUS_MARK = { done: "✓", current: "●", upcoming: "○", na: "–" };

export interface Focus { stage: number; field?: string; seq: number }

/** When this person last pressed "Save & advance" (or recorded a decision) here: the stage-advance sequence moves focus
 * to the next stage only for their own advance, never for one that arrives from someone else. */
let advancedAt = 0;
const markAdvance = () => { advancedAt = Date.now(); };
export const advancedJustNow = () => Date.now() - advancedAt < 10000;

/** A decision stage's outcome: what was decided, how it reads (green ok, amber waiting, red closed), and who decided
 * and when (from the Activity Log, or the intake fields for the first stage). Seeded sample work has no log, so a
 * stage it went past shows the decision that let it through: Proceed at an evaluation, the approval at a gate. */
export interface StageDecisionInfo { text: string; tone: "ok" | "warn" | "bad"; at?: string | null; by?: string | null }
function decisionOf(p: Proposal, s: StageInfo, activity: Activity[] | undefined): StageDecisionInfo | null {
  if (s.no === 1) {
    const d = String(p["Intake Decision"] ?? "");
    if (!d || d === "Pending") return null;
    return { text: d, tone: d === "Accepted" ? "ok" : "bad", at: p["Intake Date"] ? String(p["Intake Date"]) : null,
      by: p["Intake Decided By"] ? String(p["Intake Decided By"]) : null };
  }
  if (s.decision === "none") return null;
  if (s.status === "done") {
    const entry = activity?.find((a) => a.changes?.Stage?.from === s.name);
    const logged = entry?.changes?.["Last Gate Decision"]?.to;
    const last = String(p["Last Gate Decision"] ?? "");
    const text = logged ? String(logged) : s.decision === "evaluation" ? "Proceed" : GATE_APPROVALS.includes(last) ? last : "Approved";
    return { text, tone: "ok", at: entry?.at ?? null, by: entry?.actor ?? null };
  }
  if (s.status === "current") {
    const last = String(p["Last Gate Decision"] ?? "");
    const stopped = p.Status === "Rejected" || p.Status === "Future Potential";
    const text = stopped ? (last === "Rejected" || last === "Future Potential" ? last : String(p.Status))
      : s.decision === "gate" && last === "Deferred" ? "Deferred" : "";
    if (!text) return null;
    const entry = activity?.find((a) => ["gate_rejected", "gate_archived", "gate_deferred"].includes(a.action));
    return { text, tone: text === "Rejected" ? "bad" : "warn", at: entry?.at ?? null, by: entry?.actor ?? null };
  }
  return null;
}

/** When and by whom each stage was reached, from the Activity Log. */
function reachedOn(activity: Activity[] | undefined, stage: string) {
  const entry = activity?.find((a) => a.changes?.Stage?.to === stage);
  return entry ? { at: entry.at, by: entry.actor } : null;
}

export function WorkflowSection({ proposal: p, person, access, viewer, canEdit, canAdvance, activity, open, toggle, focus, reveal, flash, tracker }: {
  proposal: Proposal; person: string; access: Access; viewer: ViewerSfas; canEdit: (f: Field) => boolean; canAdvance: boolean;
  activity: Activity[] | undefined; open: Set<number>; toggle: (no: number) => void; focus: Focus | null;
  reveal: (stage: number, field?: string) => void; flash: (m: string) => void;
  tracker: (extra: ReactNode) => ReactNode;   // the stage tracker, given what sits on its header row
}) {
  const stages = workflowOf(p, viewer);
  const gaps = earlierGaps(p, viewer);
  const proposer = isProposer(person);
  const active = p.Status === "Active" && p["Intake Decision"] === "Accepted";
  return (
    <section className="card workflow" id="workflow" data-nav="Workflow" aria-labelledby="workflow-title">
      {/* one card: the section's heading, the stage tracker (with Send back), then the stages right under it */}
      <div className="section-head"><h2 id="workflow-title">Workflow</h2></div>
      {tracker(active && canSendBack(person, p, access) ? <SendBack proposal={p} person={person} stages={stages} flash={flash} /> : null)}
      <ol className="wf-list usa-accordion usa-accordion--bordered">
        {stages.map((s) => (
          <StageRow key={s.no} stage={s} proposal={p} person={person} proposer={proposer}
            gap={gaps.some((g) => g.no === s.no)} canEdit={canEdit} canAdvance={canAdvance && active}
            reached={reachedOn(activity, s.name)} decided={decisionOf(p, s, activity)} open={open.has(s.no)} toggle={() => toggle(s.no)}
            focus={focus?.stage === s.no ? focus : null} gaps={s.status === "current" ? gaps : []} reveal={reveal} flash={flash}
            viewer={viewer} />
        ))}
      </ol>
    </section>
  );
}

function StageRow({ stage: s, proposal: p, person, proposer, gap, canEdit, canAdvance, reached, decided, open, toggle, focus, gaps, reveal, flash, viewer }: {
  stage: StageInfo; proposal: Proposal; person: string; proposer: boolean; gap: boolean; canEdit: (f: Field) => boolean;
  canAdvance: boolean; reached: { at: string; by: string | null } | null; decided: StageDecisionInfo | null; open: boolean; toggle: () => void;
  focus: Focus | null; gaps: StageInfo[]; reveal: (stage: number, field?: string) => void; flash: (m: string) => void;
  viewer: ViewerSfas;
}) {
  // The count follows what's typed in the open form, before it's saved
  const [live, setLive] = useState<{ missing: number; required: number } | null>(null);
  useEffect(() => { if (!open) setLive(null); }, [open, p]);
  const requiredCount = live?.required ?? s.fields.filter((f) => s.required.has(f.name)).length;
  const filled = requiredCount - (live?.missing ?? s.missing.length);
  const intakeStage = s.no === 1;
  const expandable = !proposer && s.status !== "na";
  const current = s.status === "current";
  const ref = useRef<HTMLLIElement>(null);
  // Asked to show a field (a link from the current stage, or a tracker click): focus it once it's on screen
  useEffect(() => {
    if (!focus || !open) return;
    const row = ref.current;
    if (!row) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    row.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: focus.field ? "center" : "start" });
    if (focus.field) {
      const el = row.querySelector<HTMLElement>(`[data-field="${CSS.escape(focus.field)}"] :is(input, select, textarea, button)`);
      el?.focus({ preventScroll: true });
    }
  }, [focus, open]);
  const intake = s.no === 1;
  return (
    <li ref={ref} id={`wf-stage-${s.no}`} className={`wf-row ${s.status}${open ? " open" : ""}`}>
      <h3 className="usa-accordion__heading">
        <button type="button" className="wf-head usa-accordion__button" onClick={expandable ? toggle : undefined}
          aria-expanded={expandable ? open : undefined} aria-controls={expandable && open ? `wf-panel-${s.no}` : undefined}
          disabled={!expandable}>
          <span className="wf-mark" aria-hidden="true">{STATUS_MARK[s.status]}</span>
          <span className="wf-name">{dashed(s.name)}
            {s.decision === "gate" && <span className="gate-tag usa-tag">Gate</span>}
            {(s.decision === "evaluation" || intake) && <span className="gate-tag usa-tag">Decision</span>}</span>
          {gap && <span className="gap-flag"><span className="amber-dot" />Items Missing</span>}
          {/* a finished stage is one line: when and by whom it was reached sits on the same line, on the right */}
          {!proposer && s.status === "done" && (decided?.at || decided?.by || reached) && (
            <span className="wf-sub caption">
              {decided && (decided.at || decided.by) ? `Decided${decided.at ? " " + whenText(decided.at) : ""}${decided.by ? " by " + decided.by : ""}`
                : reached ? `Reached ${localDate(reached.at)}${reached.by ? " by " + reached.by : ""}` : ""}
            </span>
          )}
          <span className={"wf-status" + (decided ? " decided" : "")}>
            {decided ? <>Status: <span className={`status-pill ${decided.tone}`}>{decided.text}</span></> : STATUS_TEXT[s.status]}
          </span>
          {!proposer && !intake && s.status !== "na" && (
            <span className="wf-count">{requiredCount ? `${filled} of ${requiredCount} filled` : s.fields.length ? "all suggested" : "nothing to fill in"}</span>
          )}
          {expandable && <span className="chev" aria-hidden="true"><Icon name="chevron" size={18} /></span>}
        </button>
      </h3>
      {/* the panel slides open and shut (motion.css, .expand); on "Save & advance" it's part of the stage-advance sequence */}
      <Expand open={expandable && open}>
        {intakeStage
          ? <IntakePanel proposal={p} person={person} flash={flash} />
          : <>
              {decided && (decided.at || decided.by) && <DecidedLine decided={decided} />}
              <StagePanel stage={s} proposal={p} person={person} canEdit={canEdit} canAdvance={canAdvance && current}
                gaps={gaps} reveal={reveal} flash={flash} viewer={viewer} onProgress={setLive} />
            </>}
      </Expand>
    </li>
  );
}

/** One stage's fields as an inline form, with Save (and on the current stage, the way forward). */
function StagePanel({ stage: s, proposal: p, person, canEdit, canAdvance: canWork, gaps, reveal, flash, viewer, onProgress }: {
  stage: StageInfo; proposal: Proposal; person: string; canEdit: (f: Field) => boolean; canAdvance: boolean;
  gaps: StageInfo[]; reveal: (stage: number, field?: string) => void; flash: (m: string) => void;
  viewer: ViewerSfas; onProgress: (counts: { missing: number; required: number }) => void;
}) {
  // A gate is the Core Team's decision: everyone else at it can fill its other fields, nothing more (the database agrees)
  const coreGate = s.decision === "gate" && !isCoreTeam(person);
  const canAdvance = canWork && !coreGate;
  // Every field this stage could ask for (PIPR ones included), so a field that appears as you type has a value to edit
  const possible = s.rule ? stageFields(s.rule, { ...p, "Goes to PIPR": "Yes" }) : s.fields;
  const [values, setValues] = useState<FormValues>(() => initialValues(possible, p));
  const [dirty, setDirty] = useState(false);
  // Counts edits, so a save that finishes while the person is still typing doesn't mark the form clean (which would
  // let the refreshed proposal overwrite what they typed during the save)
  const edits = useRef(0);
  // The fields this person has changed: only these are saved, so a field someone else saved meanwhile isn't overwritten
  const touched = useRef(new Set<string>());
  const [othersUpdated, setOthersUpdated] = useState(false);
  const shownFrom = useRef(p);   // the proposal the form's untouched fields were last taken from
  const edit = (v: FormValues) => {
    for (const k of Object.keys(v)) if (JSON.stringify(v[k]) !== JSON.stringify(values[k])) touched.current.add(k);
    edits.current++;
    setValues(v);
    setDirty(true);
  };
  const [busy, setBusy] = useState(false);
  // Save feedback on the button that was pressed: "Saving…" while the request runs, then "Saved" for a moment
  const [pressed, setPressed] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(null), 1000);
    return () => clearTimeout(timer);
  }, [saved]);
  const phase = (button: string) => (busy && pressed === button ? "saving" : saved === button ? "saved" : "idle");
  const [error, setError] = useState<string | null>(null);
  const [skipping, setSkipping] = useState(false);
  const [skipReason, setSkipReason] = useState("");
  const [decision, setDecision] = useState("");
  const [note, setNote] = useState("");
  const [conditions, setConditions] = useState("");
  // Someone else saved meanwhile: show their values. While this person is typing, only the fields they haven't touched
  // move to the new values (theirs stay), with a note if any of this stage's fields changed under them.
  useEffect(() => {
    const fresh = initialValues(possible, p);
    if (!dirty) {
      touched.current.clear();
      setOthersUpdated(false);
      setValues(fresh);
    } else if (shownFrom.current !== p) {
      const before = initialValues(possible, shownFrom.current);
      if (possible.some((f) => JSON.stringify(before[f.name]) !== JSON.stringify(fresh[f.name]))) setOthersUpdated(true);
      setValues((v) => ({ ...v, ...Object.fromEntries(possible.filter((f) => !touched.current.has(f.name)).map((f) => [f.name, fresh[f.name]])) }));
    }
    shownFrom.current = p;
  }, [p, dirty]); // eslint-disable-line react-hooks/exhaustive-deps
  // What the stage asks for given what's typed so far: Goes to PIPR = Yes shows the PIPR fields at once
  const typed: Record<string, Value> = Object.fromEntries(possible.map((f) => [f.name, cleanValue(f, values[f.name] ?? "")]));
  const fields = s.rule ? stageFields(s.rule, { ...p, ...typed }) : s.fields;
  // Outcome "Other" makes Outcome Notes required
  const requiredHere = (f: Field) => s.required.has(f.name) || (f.name === "Outcome Notes" && typed.Outcome === OTHER_OUTCOME);
  // A core-team-only field (OSDI Priority at the Commitment Gate) that's still empty: others just wait for it
  const waiting = fields.filter((f) => f.coreOnly && !isCoreTeam(person) && !isFilled(p[f.name]));
  const shown = fields.filter((f) => !waiting.includes(f));
  const editable = shown.filter(canEdit);
  const next = nextStage(p, s.no);
  const working: Record<string, Value> = Object.fromEntries(fields.map((f) => [f.name, typed[f.name]]));
  const missingNow = fields.filter((f) => requiredHere(f) && !fieldFilled(f, { ...p, ...working }, viewer));
  const requiredNow = fields.filter(requiredHere).length;
  useEffect(() => { onProgress({ missing: missingNow.length, required: requiredNow }); }, [missingNow.length, requiredNow]); // eslint-disable-line react-hooks/exhaustive-deps
  const evaluation = s.decision === "evaluation";
  const choices = evaluation ? EVALUATION_CHOICES : GATE_CHOICES;
  const approving = decision === "Approved" || decision === "Approved with conditions" || decision === "Proceed";
  const archiving = decision === "Rejected" || decision === "Future Potential";

  async function save(): Promise<string[]> {
    const changes = Object.fromEntries(editable.filter((f) => touched.current.has(f.name)).map((f) => [f.name, working[f.name]]));
    const seq = edits.current;
    const changed = await saveProposal(p, changes, person);
    if (edits.current === seq) { touched.current.clear(); setOthersUpdated(false); setDirty(false); }
    return changed;
  }
  // Rejecting at a decision and recording the Outcome can't be undone with one press: each asks first (InlineConfirm)
  const [confirming, setConfirming] = useState<"reject" | "finish" | null>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  async function run(action: () => Promise<string>, kind: "save" | "advance" | "gate" = "save", button = "save") {
    setBusy(true);
    setPressed(button);
    setSaved(null);
    setError(null);   // a retry clears the old error at once: it no longer describes what's on screen
    try {
      if (kind !== "save") markAdvance();
      flash(await action());
      setSaved(button);
      setConfirming(null);   // done: the confirm closes (a second Enter can't run it again)
      setError(null);
      setSkipping(false);
      setSkipReason("");
    } catch (e) {
      setError(errorText(e).replace(/^Something went wrong saving: /, ""));
    } finally {
      setBusy(false);
    }
  }
  const saveOnly = (button = "save") => run(async () => {
    const changed = await save();
    const outcome = (changed.includes("Outcome") || changed.includes("Outcome Notes")) && !next ? String(working.Outcome ?? "") : "";
    const finished = outcome === "Not selected" ? " Finished as Not selected: it's Rejected, in the Archive."
      : outcome ? ` Finished: ${outcome}. It's now Completed, in the Archive.` : "";
    return (changed.length ? `Saved ${s.name}: ${changed.join(", ")}.` : "No changes to save.") + finished;
  }, "save", button);
  const saveAndAdvance = (skip?: string) => run(async () => {
    await save();
    await advanceStage(p, person, { skipReason: skip });
    return `Moved to ${next?.name}.${skip ? ` Advanced with ${missingNow.length} item(s) missing (logged).` : ""}`;
  }, "advance", skip ? "skip" : "advance");
  /** What stops a decision being recorded as it stands (shown at once, nothing saved), or null */
  function gateProblem(): string | null {
    if (!decision) return "Pick a decision.";
    if (archiving && !note.trim()) return `Give an Archive Reason for ${decision === "Rejected" ? "rejecting it" : "Future Potential"}.`;
    if (decision === "Approved with conditions" && !conditions.trim()) return 'Write the conditions for "Approved with conditions".';
    if (approving && missingNow.length && !skipReason.trim()) {
      setSkipping(true);
      return `${missingNow.length} item(s) still missing. Fill them in, or give a reason to approve anyway.`;
    }
    return null;
  }
  const recordGate = () => run(async () => {
    const problem = gateProblem();
    if (problem) throw new Error(problem);
    await save();
    await advanceStage(p, person, { gateDecision: decision, note, conditions: decision === "Approved with conditions" ? conditions : undefined,
      skipReason: approving && missingNow.length ? skipReason : undefined });
    return decision === "Deferred" ? `Gate deferred: ${s.name} stays the current stage.`
      : archiving ? `${decision}: it's in ${closedHome(decision)} now.`
        : decision === "Proceed" ? `Proceed: moved to ${next?.name}.`
          : `${decision} at ${s.name}. Approved Budget recorded; moved to ${next?.name}.`;
  }, s.decision === "gate" ? "gate" : "advance", "decide");
  // Rejecting (at a gate or the Idea Evaluation decision) and Future Potential at the Idea Evaluation decision archive
  // the proposal: those ask first
  const asksFirst = decision === "Rejected" || (evaluation && decision === "Future Potential");
  const askGate = () => {
    if (!asksFirst) return recordGate();
    const problem = gateProblem();
    if (problem) { setError(problem); return; }
    setError(null);
    setConfirming("reject");
  };
  const finishing = canAdvance && !next && !missingNow.length && editable.length > 0;
  useEffect(() => {
    if (finishing || confirming !== "finish") return;
    setConfirming(null);
    if (primaryRef.current?.isConnected) primaryRef.current.focus({ preventScroll: true });
  }, [finishing]); // eslint-disable-line react-hooks/exhaustive-deps
  const outcome = String(working.Outcome ?? "");
  // Required fields first, then the suggested ones
  const shownFields = [...shown].sort((a, b) => Number(!requiredHere(a)) - Number(!requiredHere(b)));
  
  const stageForm = fields.length === 0 ? <p className="caption">Nothing to fill in.</p>
    : shownFields.length === 0 ? null
      : editable.length ? (
        <FormInputs fields={shownFields} values={values} canEdit={canEdit} suggested={(f) => !requiredHere(f)} required={requiredHere}
          setValues={edit} />
      ) : <ShowFields fields={shownFields} record={p} />;
  // At a Core Team gate the stage's own fields (OSDI Priority) and the decision are filled together
  const mergeGate = canAdvance && s.decision === "gate" && editable.length > 0;

  return (
    <div id={`wf-panel-${s.no}`} className={"wf-panel usa-accordion__content" + (canWork ? " current" : "")}>
      {/* earlier gaps: one line, marked like the tracker's "Items missing" (amber dot and words), each gap a link to it */}
      {canWork && gaps.length > 0 && (
        <p className="wf-gaps">
          <span className="gap-flag"><span className="amber-dot" aria-hidden="true" />
            {gaps.reduce((n, g) => n + g.missing.length, 0)} item(s) from earlier stages still missing:</span>
          {gaps.flatMap((g) => g.missing.map((f) => (
            <button type="button" key={g.no + f.name} className="link-button" onClick={() => reveal(g.no, f.name)}>
              {g.name.replace(/^\d+ - /, "")}: {f.name}
            </button>
          )))}
        </p>
      )}
      {othersUpdated && <Message kind="info">Someone else updated this stage. Your changes are kept; the rest shows what they saved.</Message>}
      {canWork && coreGate ? (
        <Message kind="info">Waiting for the Core Team to {waiting.length ? `set ${waiting.map((f) => f.name).join(" and ")} and ` : ""}decide.</Message>
      ) : waiting.length > 0 && (
        <Message kind="info">Waiting for the Core Team to set {waiting.map((f) => f.name).join(" and ")}.</Message>
      )}
      {/* at a Core Team gate the fields and the decision share one ruled grid (.gate-group); .gate-box stays the decision */}
      <div className={mergeGate ? "gate-group" : "stage-body"}>
      {stageForm}
      {canAdvance && s.gate && (
        <div className="gate-box">
          <div className="grid2">
            {/* every choice visible: a radio group drawn as segmented buttons (arrow keys move between them) */}
            <fieldset className="decision-choices">
              <legend className="input-label">{evaluation ? "Decision *" : "Gate Decision *"}</legend>
              <div className="segmented">
                {choices.map((c) => (
                  <label key={c} className={"segment-choice" + (decision === c ? " on" : "")}>
                    <input type="radio" name={`decision-${p.ID}-${s.no}`} value={c} checked={decision === c}
                      onChange={() => { setDecision(c); setConfirming(null); }} />
                    <span>{decision === c && <Icon name="check" size={16} />}{c}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="input-box">
              <span className="input-label">{archiving ? "Archive Reason *" : "Note"}</span>
              <input className="usa-input" type="text" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
          </div>
          {decision === "Approved with conditions" && (
            <label className="input-box">
              <span className="input-label">Conditions *</span>
              <textarea className="usa-textarea" rows={2} maxLength={4000} value={conditions} onChange={(e) => setConditions(e.target.value)} />
            </label>
          )}
        </div>
      )}
      </div>
      {canAdvance && next && skipping && (
        <div className="skip-box">
          <label className="input-box">
            <span className="input-label">{s.gate ? `Reason for deciding with ${missingNow.length} item(s) missing *`
              : `Why advance with ${missingNow.length} item(s) missing? *`}</span>
            <input className="usa-input" type="text" maxLength={300} value={skipReason} autoFocus onChange={(e) => setSkipReason(e.target.value)} />
          </label>
          {!s.gate && (
            <button className="btn usa-button usa-button--outline" disabled={busy || !skipReason.trim()} onClick={() => saveAndAdvance(skipReason)}>
              <SaveLabel phase={phase("skip")}>Advance to {next.name} Anyway</SaveLabel>
            </button>
          )}
          <button type="button" className="link-button" onClick={() => { setSkipping(false); setSkipReason(""); }}>Cancel</button>
        </div>
      )}
      {error && <Message kind="error">{error}</Message>}
      {/* The stage's one primary action is always the last thing in the panel, bottom left; the rest are text buttons */}
      {(editable.length > 0 || canAdvance) && (
        <div className={"wf-actions" + (canAdvance && s.gate ? " decide" : "")}>
          {canAdvance && s.gate ? (
            <>
              <button ref={primaryRef} className="btn primary usa-button" disabled={busy} onClick={askGate}>
                <SaveLabel phase={phase("decide")}>{evaluation ? "Record Decision" : "Record Gate Decision"}</SaveLabel>
              </button>
              {/* fill in the gate's fields (like OSDI Priority) without deciding yet */}
              {editable.length > 0 && <button className="btn-tertiary usa-button usa-button--unstyled" disabled={busy} onClick={() => saveOnly()}>
                <SaveLabel phase={phase("save")}>Save Without Deciding</SaveLabel>
              </button>}
            </>
          ) : canAdvance && next && !missingNow.length ? (
            <>
              <button className="btn primary usa-button" disabled={busy} onClick={() => saveAndAdvance()}>
                <SaveLabel phase={phase("advance")}>Save &amp; Advance to {next.name} →</SaveLabel>
              </button>
              {editable.length > 0 && <button className="btn-tertiary usa-button usa-button--unstyled" disabled={busy} onClick={() => saveOnly()}>
                <SaveLabel phase={phase("save")}>Save</SaveLabel>
              </button>}
            </>
          ) : finishing ? (
            // the last stage: saving the Outcome finishes the proposal, so it asks first
            <button ref={primaryRef} className="btn primary usa-button" disabled={busy} onClick={() => { setError(null); setConfirming("finish"); }}>
              <SaveLabel phase={phase("save")}>Save &amp; Finish</SaveLabel>
            </button>
          ) : editable.length > 0 && (
            <button className={canAdvance ? "btn primary usa-button" : "btn usa-button usa-button--outline"} disabled={busy} onClick={() => saveOnly()}>
              <SaveLabel phase={phase("save")}>Save</SaveLabel>
            </button>
          )}
          {canAdvance && !s.gate && next && missingNow.length > 0 && (
            <span className="caption">{missingNow.length} item(s) left before this stage is complete.</span>
          )}
          {canAdvance && next && !s.gate && missingNow.length > 0 && !skipping && (   /* never at a decision or gate */
            <button type="button" className="link-button secondary" onClick={() => setSkipping(true)}>Advance Anyway…</button>
          )}
        </div>
      )}
      {confirming === "reject" && decision === "Rejected" && (
        <InlineConfirm danger busy={busy} returnTo={primaryRef} confirmLabel="Reject and Close"
          title={<>Reject “{String(p.Title)}” at {dashed(s.name)}?</>}
          onCancel={() => setConfirming(null)} onConfirm={() => recordGate()}>
          It leaves the workflow and moves to the Archive as Rejected, with your Archive Reason. Only the Core Team can
          bring it back, through Return to Intake.
        </InlineConfirm>
      )}
      {confirming === "reject" && evaluation && decision === "Future Potential" && (
        <InlineConfirm busy={busy} returnTo={primaryRef} confirmLabel="Move to the Idea Bank"
          title={<>Move “{String(p.Title)}” to the Idea Bank as Future Potential?</>}
          onCancel={() => setConfirming(null)} onConfirm={() => recordGate()}>
          This moves it to the Idea Bank as Future Potential, with your Archive Reason, and it leaves the workflow. Only
          the Core Team can bring it back, through Return to Intake.
        </InlineConfirm>
      )}
      {confirming === "finish" && finishing && (
        <InlineConfirm busy={busy} returnTo={primaryRef} confirmLabel={`Finish as ${outcome}`}
          title={<>Finish “{String(p.Title)}” with the Outcome “{outcome}”?</>}
          onCancel={() => setConfirming(null)} onConfirm={() => saveOnly()}>
          {outcome === "Not selected" ? "It is closed as Rejected, in the Archive." : "It becomes Completed, in the Archive."} Only
          the Core Team can reopen it.
        </InlineConfirm>
      )}
    </div>
  );
}

function SendBack({ proposal: p, person, stages, flash }: {
  proposal: Proposal; person: string; stages: StageInfo[]; flash: (m: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const earlier = stages.filter((s) => s.status === "done" && s.no >= 2 && s.no < stageNumber(p.Stage));
  const [target, setTarget] = useState(earlier.length ? earlier[earlier.length - 1].no : 0);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  if (!earlier.length) return null;
  if (!open) return <button className="btn-tertiary send-back-open usa-button usa-button--unstyled" onClick={() => setOpen(true)}><Icon name="restart" /> Send Back…</button>;
  async function go() {
    try {
      await sendBackStage(p, person, target, reason);
      flash(`Sent back to ${stages[target - 1].name}.`);
      setOpen(false);
      setReason("");
    } catch (e) {
      setError(errorText(e).replace(/^Something went wrong saving: /, ""));
    }
  }
  return (
    <div className="send-back">
      <select className="usa-select" value={target} onChange={(e) => setTarget(Number(e.target.value))} aria-label="Send back to stage">
        {earlier.map((s) => <option key={s.no} value={s.no}>{s.name}</option>)}
      </select>
      <input className="usa-input" type="text" placeholder="Reason *" maxLength={300} value={reason} aria-label="Reason for sending back"
        onChange={(e) => setReason(e.target.value)} />
      <button className="btn usa-button usa-button--outline" disabled={!reason.trim()} onClick={go}>Send Back</button>
      <button className="link-button" onClick={() => setOpen(false)}>Cancel</button>
      {error && <Message kind="error">{error}</Message>}
    </div>
  );
}

/** The first stage (Idea Generation) once the intake decision is made: its status (the decision), who made it and when,
 * the SFA the proposer suggested, and the Intake Notes (why it was accepted), which the Core Team can add to later. */
function IntakePanel({ proposal: p, person, flash }: { proposal: Proposal; person: string; flash: (m: string) => void }) {
  const [notes, setNotes] = useState(String(p["Intake Notes"] ?? ""));
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (!editing) setNotes(String(p["Intake Notes"] ?? "")); }, [p, editing]);
  const canWrite = isCoreTeam(person) && !isFinished(p);
  async function save() {
    setBusy(true);
    try {
      const changed = await saveProposal(p, { "Intake Notes": notes.trim() || null }, person);
      flash(changed.length ? "Saved the Intake Notes." : "No changes to save.");
      setEditing(false);
      setError(null);
    } catch (e) {
      setError(errorText(e).replace(/^Something went wrong saving: /, ""));
    } finally {
      setBusy(false);
    }
  }
  const box = (label: string, value: ReactNode) => (
    <div className="field-view"><div className="f-label">{label}</div><div className="f-value">{value}</div></div>
  );
  const decision = String(p["Intake Decision"] ?? "");
  return (
    <div id="wf-panel-1" className="wf-panel usa-accordion__content intake-panel">
      {decision && decision !== "Pending" && (
        <DecidedLine decided={{ text: decision, tone: decision === "Accepted" ? "ok" : "bad",
          at: p["Intake Date"] ? String(p["Intake Date"]) : null, by: p["Intake Decided By"] ? String(p["Intake Decided By"]) : null }} />
      )}
      <div className="field-grid">
        {box("Status", decision ? <span className={`status-pill ${decision === "Accepted" ? "ok" : "bad"}`}>{decision}</span> : "—")}
        {box("Decided By", p["Intake Decided By"] ? String(p["Intake Decided By"]) : "—")}
        {box("Date", p["Intake Date"] ? formatDate(p["Intake Date"]) : "—")}
        {box("Suggested SFA", p["Suggested SFA"] ? String(p["Suggested SFA"]) : "—")}
        <div className="field-view wide">
          <div className="f-label">Intake Notes</div>
          <div className="f-value">
            {editing ? (
              <textarea className="usa-textarea" rows={3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)}
                aria-label="Intake Notes" autoFocus />
            ) : (p["Intake Notes"] ? String(p["Intake Notes"]) : <span className="empty">—</span>)}
          </div>
        </div>
      </div>
      {error && <Message kind="error">{error}</Message>}
      {canWrite && (
        <div className="wf-actions">
          {editing ? (
            <>
              <button className="btn primary usa-button" disabled={busy} onClick={save}><SaveLabel phase={busy ? "saving" : "idle"}>Save Notes</SaveLabel></button>
              <button type="button" className="btn-tertiary usa-button usa-button--unstyled" onClick={() => setEditing(false)}>Cancel</button>
            </>
          ) : (
            <button className="btn usa-button usa-button--outline" onClick={() => setEditing(true)}><Icon name="edit" /> {p["Intake Notes"] ? "Edit Notes" : "Add Notes"}</button>
          )}
        </div>
      )}
    </div>
  );
}

/** Who made a stage's decision and when, with a link to its entry in the Activity Log. */
function DecidedLine({ decided }: { decided: StageDecisionInfo }) {
  return (
    <p className="decided-line">
      Decision: <span className={`status-pill ${decided.tone}`}>{decided.text}</span>
      {decided.at && <> · {whenText(decided.at)}</>}{decided.by && <> · by <b>{decided.by}</b></>}
      <button type="button" className="link-button" onClick={() => document.getElementById("activity-log")?.scrollIntoView({ block: "start" })}>
        View in Activity Log
      </button>
    </p>
  );
}

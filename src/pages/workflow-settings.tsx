// THE WORKFLOW PAGE (OSDI Core Team): OSDI's own stages. Rename, describe, reorder, add and remove stages; mark the
// ones that end with a decision; pick each stage's fields (required or suggested) and the work types it applies to.
// Saving stores a new version in the database (the same for everyone, everywhere) and logs it; proposals in a renamed
// or moved stage follow it, and the ones in a removed stage go where the Core Team says.
import { dashed } from "../logic";
import { useState } from "react";
import { DEFAULT_WORKFLOW, FIELDS, StageDecision, StageDef, WORK_TYPES, WorkflowDef, stageLabel } from "../config";
import { Icon, Message, Pills } from "../components";
import { LoadError, PageProps, errorText } from "./shared";
import { saveWorkflow, useStageCounts, useWorkflowDef, useWorkflowHistory } from "../store";
import { stageField } from "../workflow-rules";

const DECISIONS: [StageDecision, string][] = [
  ["none", "No decision: it moves on when ready"],
  ["gate", "Gate: Approved / Approved with conditions / Deferred / Rejected"],
  ["evaluation", "Decision: Proceed / Future Potential / Rejected"],
];
const STAGE_FIELDS = FIELDS.filter((f) => stageField(f) && f.type !== "sfaRank"
  && !["Status", "SFA", "Archive Reason", "Last Gate Decision", "Stage"].includes(f.name)).map((f) => f.name);
const strip = (d: WorkflowDef) => JSON.stringify(d.stages);
const localTime = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

export function WorkflowPage({ person, flash }: PageProps) {
  const saved = useWorkflowDef();
  const history = useWorkflowHistory();
  const counts = useStageCounts(true);
  const base = saved.data ?? DEFAULT_WORKFLOW;
  const [draft, setDraft] = useState<WorkflowDef | null>(null);
  const [startedFrom, setStartedFrom] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [moves, setMoves] = useState<Record<string, string>>({});
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const working = draft ?? base;
  const dirty = draft !== null && strip(draft) !== strip(base);
  const change = (next: StageDef[]) => {
    if (!draft) setStartedFrom(base.version);
    setDraft({ ...working, stages: next });
    setAsking(false);
  };
  const setStage = (i: number, patch: Partial<StageDef>) => change(working.stages.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const move = (i: number, by: number) => {
    const next = [...working.stages];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    change(next);
  };
  // Stages this version removes that still have proposals in them: those need somewhere to go
  const ids = new Set(working.stages.map((s) => s.id));
  const removed = base.stages.map((s, i) => ({ stage: s, label: stageLabel(i + 1, s.name) }))
    .filter(({ stage }) => !ids.has(stage.id))
    .map((r) => ({ ...r, count: counts.data?.[r.label] ?? 0 }))
    .filter((r) => r.count > 0);
  const targets = working.stages.slice(1);
  const usedFields = new Set(working.stages.flatMap((s) => s.fields.map((f) => f.name)));
  const names = working.stages.map((s) => s.name.trim().toLowerCase());
  const problem = names.some((n) => !n) ? "Every stage needs a name."
    : new Set(names).size !== names.length ? "Two stages have the same name." : null;
  const meanwhile = draft && startedFrom !== null && base.version !== startedFrom;

  async function save() {
    if (problem) { setError(problem); return; }
    if (removed.length && (!asking || removed.some((r) => !moves[r.stage.id]))) {
      setAsking(true);
      setError(asking ? "Choose where to move the work items in each removed stage." : null);
      return;
    }
    setBusy(true);
    try {
      const result = await saveWorkflow(working, person, moves, note);
      flash(`Saved workflow version ${result.version}.`
        + (result.relabeled ? ` ${result.relabeled} work item${result.relabeled === 1 ? "" : "s"} relabeled.` : "")
        + (result.moved ? ` ${result.moved} moved out of removed stages.` : ""));
      setDraft(null); setNote(""); setMoves({}); setAsking(false); setError(null);
    } catch (e) {
      setError(errorText(e).replace(/^Something went wrong saving: /, ""));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>Workflow</h1>
      {base.updatedAt && (
        <p className="caption page-intro">Current version: {base.version}{base.updatedBy ? ` · saved by ${base.updatedBy}` : ""} · {localTime(base.updatedAt)}</p>
      )}
      <LoadError error={saved.error} />
      {meanwhile && <Message kind="warn">Someone saved version {base.version} while you were editing. Saving now replaces it with your version.</Message>}
      <ol className="wf-editor">
        {working.stages.map((s, i) => (
          <StageEditor key={s.id} stage={s} no={i + 1} last={i === working.stages.length - 1} usedFields={usedFields}
            count={counts.data?.[stageLabel(base.stages.findIndex((b) => b.id === s.id) + 1, base.stages.find((b) => b.id === s.id)?.name ?? "")] ?? 0}
            onChange={(patch) => setStage(i, patch)} onMove={(by) => move(i, by)}
            onRemove={() => change(working.stages.filter((_, j) => j !== i))} />
        ))}
      </ol>
      <button className="btn usa-button usa-button--outline" onClick={() => change([...working.stages, {
        id: `stage-${Date.now().toString(36)}`, name: `New stage ${working.stages.length + 1}`, about: "", decision: "none", fields: [], workTypes: null,
      }])}><Icon name="add" /> Add a Stage</button>

      {asking && removed.length > 0 && (
        <div className="card wf-moves" role="alertdialog" aria-label="Where should these work items go?">
          <h2 className="card-title">Where should these work items go?</h2>
          {removed.map((r) => (
            <label key={r.stage.id} className="input-box">
              <span className="input-label">{r.count} work item{r.count === 1 ? " is" : "s are"} in “{dashed(r.label)}”, which this version removes. Move {r.count === 1 ? "it" : "them"} to:</span>
              <select className="usa-select" value={moves[r.stage.id] ?? ""} onChange={(e) => setMoves({ ...moves, [r.stage.id]: e.target.value })}
                aria-label={`Move work items from ${r.label} to`}>
                <option value="">Choose a stage</option>
                {targets.map((t) => <option key={t.id} value={t.id}>{dashed(stageLabel(working.stages.indexOf(t) + 1, t.name))}</option>)}
              </select>
            </label>
          ))}
        </div>
      )}
      <div className="wf-save card">
        <label className="input-box">
          <span className="input-label">What Changed (optional)</span>
          <input className="usa-input" type="text" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        {(error || (dirty && problem)) && <Message kind="error">{error ?? problem}</Message>}
        <div className="wf-actions">
          <button className="btn primary usa-button" disabled={!dirty || busy} onClick={save}>
            {busy ? "Saving…" : asking && removed.length ? "Move Them and Save" : `Save as Version ${base.version + 1}`}
          </button>
          <button className="btn usa-button usa-button--outline" disabled={!draft || busy} onClick={() => { setDraft(null); setAsking(false); setError(null); setMoves({}); }}>Discard Changes</button>
          {!dirty && <span className="caption">No unsaved changes.</span>}
        </div>
      </div>
      <section className="card wf-history">
        <h2 className="card-title">History</h2>
        {!history.data?.length ? <p className="caption">No versions yet.</p> : (
          <ol>
            {history.data.map((h) => (
              <li key={h.version + h.at}><b>Version {h.version}</b> · {h.actor ?? "—"} · {localTime(h.at)}{h.note ? ` · ${h.note}` : ""}</li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}

function StageEditor({ stage: s, no, last, usedFields, count, onChange, onMove, onRemove }: {
  stage: StageDef; no: number; last: boolean; usedFields: Set<string>; count: number;
  onChange: (patch: Partial<StageDef>) => void; onMove: (by: number) => void; onRemove: () => void;
}) {
  const intake = !!s.intake;
  const [adding, setAdding] = useState("");
  const setField = (i: number, patch: Partial<StageDef["fields"][number]>) =>
    onChange({ fields: s.fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) });
  const moveField = (i: number, by: number) => {
    const next = [...s.fields];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    onChange({ fields: next });
  };
  return (
    <li className="card wf-stage-edit" data-stage={s.id}>
      <div className="card-title wf-stage-head">
        <h2 className="wf-stage-title"><span className="wf-no" aria-hidden="true">{no}</span> Stage {no}</h2>
        {!intake && (
          <span className="wf-stage-buttons">
            <button type="button" className="icon-btn" disabled={no <= 2} onClick={() => onMove(-1)} title="Move up" aria-label={`Move stage ${no} up`}><Icon name="up" size={16} /></button>
            <button type="button" className="icon-btn" disabled={last} onClick={() => onMove(1)} title="Move down" aria-label={`Move stage ${no} down`}><Icon name="down" size={16} /></button>
            <button type="button" className="btn-tertiary usa-button usa-button--unstyled" onClick={onRemove} aria-label={`Remove stage ${no}`}>Remove</button>
          </span>
        )}
      </div>
      <label className="input-box">
        <span className="input-label">Name</span>
        <input className="usa-input" type="text" maxLength={80} value={s.name} onChange={(e) => onChange({ name: e.target.value })} aria-label={`Stage ${no} name`} />
      </label>
      <div className="caption">{count ? `${count} work item${count === 1 ? "" : "s"} in this stage now` : "Nothing in this stage now"}
</div>
      <label className="input-box">
        <span className="input-label">Description</span>
        <textarea className="usa-textarea" rows={2} maxLength={600} value={s.about} onChange={(e) => onChange({ about: e.target.value })} aria-label={`Stage ${no} description`} />
      </label>
      {!intake && <>
        <label className="input-box">
          <span className="input-label">Ends With</span>
          <select className="usa-select" value={s.decision} onChange={(e) => onChange({ decision: e.target.value as StageDecision })} aria-label={`Stage ${no} decision`}>
            {DECISIONS.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
          </select>
        </label>
        <div className="input-box">
          <span className="input-label">Work Types It Applies To</span>
          <Pills field="Work Type" options={WORK_TYPES} picked={s.workTypes ?? []} onChange={(v) => onChange({ workTypes: v.length ? v : null })} />
        </div>
        <div className="wf-fields">
          <span className="input-label">Fields</span>
          {!s.fields.length && <p className="caption">Nothing to fill in at this stage.</p>}
          <ul className="wf-field-list">
            {s.fields.map((f, i) => (
              <li key={f.name} data-field={f.name}>
                <span className="wf-field-name">{f.name}</span>
                <select className="usa-select" value={f.required ? "required" : "suggested"} onChange={(e) => setField(i, { required: e.target.value === "required" })}
                  aria-label={`${f.name}: required or suggested`}>
                  <option value="required">Required</option>
                  <option value="suggested">Suggested</option>
                </select>
                <span className="pipr-check usa-checkbox">
                  <input className="usa-checkbox__input" id={`pipr-${s.id}-${i}`} type="checkbox" checked={!!f.pipr}
                    onChange={(e) => setField(i, { pipr: e.target.checked || undefined })} />
                  <label className="usa-checkbox__label" htmlFor={`pipr-${s.id}-${i}`}>only if Goes to PIPR = Yes</label>
                </span>
                <button type="button" className="icon-btn" disabled={i === 0} onClick={() => moveField(i, -1)} title="Move up" aria-label={`Move ${f.name} up`}><Icon name="up" size={16} /></button>
                <button type="button" className="icon-btn" disabled={i === s.fields.length - 1} onClick={() => moveField(i, 1)} title="Move down" aria-label={`Move ${f.name} down`}><Icon name="down" size={16} /></button>
                <button type="button" className="icon-btn" onClick={() => onChange({ fields: s.fields.filter((_, j) => j !== i) })} title="Remove" aria-label={`Remove ${f.name}`}><Icon name="close" size={16} /></button>
              </li>
            ))}
          </ul>
          <div className="wf-add-field">
            <select className="usa-select" value={adding} onChange={(e) => setAdding(e.target.value)} aria-label={`Add a field to stage ${no}`}>
              <option value="">Add a field…</option>
              {STAGE_FIELDS.filter((n) => !usedFields.has(n)).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            <button type="button" className="btn usa-button usa-button--outline" disabled={!adding} onClick={() => { onChange({ fields: [...s.fields, { name: adding, required: true }] }); setAdding(""); }}>Add Field</button>
          </div>
        </div>
      </>}
    </li>
  );
}

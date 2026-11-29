// THE GUIDED WORKFLOW: which stages apply to a proposal, what each still needs, and what comes next.
// The stages are OSDI's own (the Workflow page; stored in the database, the same for everyone). The app loads them
// once and whenever they change (setWorkflow); until then it uses DEFAULT_WORKFLOW from config.ts.
// The database applies the same rules (wf_* functions in schema.sql) to enforce the order and fill the Tracker.
import {
  CORE_TEAM, DEFAULT_WORKFLOW, FIELDS, Field, NOT_YET_VALUES, PEOPLE, StageDecision, StageDef, WorkflowDef, stageLabel,
} from "./config";
import {
  Access, Proposal, Value, appliesTo, asList, fieldDef, isArchived, isCoreTeam, isPending, isPerSfa, sfaValue,
} from "./logic";

/** A stage as the app uses it: its number, label ("3 - Concept Development") and rules. */
export interface Stage {
  no: number;
  id: string;
  title: string;           // "Concept Development"
  label: string;           // "3 - Concept Development" (what a proposal's Stage holds)
  about: string;
  decision: StageDecision;
  gate: boolean;           // ends with a decision (gate or evaluation)
  intake: boolean;
  fields: { name: string; required: boolean; pipr: boolean }[];
  workTypes: string[] | null;
}

function compile(def: WorkflowDef): { def: WorkflowDef; stages: Stage[] } {
  return {
    def,
    stages: def.stages.map((s: StageDef, i) => ({
      no: i + 1, id: s.id, title: s.name, label: stageLabel(i + 1, s.name), about: s.about ?? "",
      decision: s.intake ? "none" : s.decision ?? "none", gate: !s.intake && (s.decision ?? "none") !== "none",
      intake: !!s.intake || i === 0,
      fields: (s.fields ?? []).filter((f) => fieldDef(f.name)).map((f) => ({ name: f.name, required: f.required !== false, pipr: !!f.pipr })),
      workTypes: s.workTypes?.length ? s.workTypes : null,
    })),
  };
}

let current = compile(DEFAULT_WORKFLOW);

/** Use this workflow from now on (the database's, when it loads or changes). Returns true if it changed. */
export function setWorkflow(def: WorkflowDef): boolean {
  if (JSON.stringify(def) === JSON.stringify(current.def)) return false;
  current = compile(def);
  return true;
}
export const workflowDef = () => current.def;
export const stages = () => current.stages;
export const stageLabels = () => current.stages.map((s) => s.label);
export const lastStageNo = () => current.stages.length;
/** The first stage after intake: where an accepted proposal starts */
export const firstWorkStage = () => current.stages[1];

/** Which stage asks for a field (for "Edit in Workflow → stage N"), if any. */
export function stageOfField(name: string): number | null {
  return current.stages.find((s) => s.fields.some((f) => f.name === name))?.no ?? null;
}

export const stageNumber = (stage: Value | undefined) => parseInt(String(stage ?? ""), 10) || 0;
export const stageName = (no: number) => current.stages[no - 1]?.label;
export const ruleFor = (no: number): Stage | undefined => current.stages[no - 1];
/** The stage a proposal's Stage label belongs to, and its description (for hover text). */
export const stageAbout = (label: Value | undefined) => current.stages.find((s) => s.label === label)?.about ?? "";

/** Does this proposal go through this stage? (Some stages are only for some work types.) */
export function stageApplies(stage: Stage, p: Proposal): boolean {
  return !stage.workTypes || stage.workTypes.includes(String(p["Work Type"] ?? ""));
}

/** The fields a stage asks for on this proposal, in fill order (TRL or CML, HITS-only fields, PIPR ones only if it goes). */
export function stageFields(stage: Stage, p: Proposal): Field[] {
  return stage.fields
    .filter((f) => !f.pipr || String(p["Goes to PIPR"] ?? "") === "Yes")
    .map((f) => fieldDef(f.name)!)
    .filter((f) => f && appliesTo(f, p));
}

export function isFilled(v: Value | undefined): boolean {
  if (v === null || v === undefined || v === "") return false;
  if (Array.isArray(v)) return v.length > 0;
  if (isPerSfa(v)) return Object.keys(v).length > 0;
  return !NOT_YET_VALUES.includes(String(v));
}

/** Whose SFA values count for per-SFA fields: an SFA manager's own SFAs; null = every SFA the proposal is tagged to. */
export type ViewerSfas = string[] | null;
export function viewerSfas(person: string, access: Access | undefined): ViewerSfas {
  if (isCoreTeam(person)) return null;
  const rule = PEOPLE[person].sees;
  return typeof rule === "object" ? access?.[person] ?? rule.SFA : null;
}

/** Is this field filled in on this proposal? A per-SFA field needs a value for each SFA that counts for the viewer. */
export function fieldFilled(f: Field, p: Record<string, Value>, viewer: ViewerSfas = null): boolean {
  if (f.type !== "sfaRank") return isFilled(p[f.name]);
  const need = asList(p.SFA).filter((s) => !viewer || viewer.includes(s));
  return need.every((s) => sfaValue(p[f.name], s) !== null);
}

export type StageStatus = "done" | "current" | "upcoming" | "na";
export interface StageInfo {
  no: number;
  name: string;                     // the label, "3 - Concept Development"
  title: string;
  about: string;
  rule?: Stage;                     // undefined for stage 1 (the intake decision)
  status: StageStatus;
  fields: Field[];                  // everything it asks for here (required and suggested)
  required: Set<string>;            // the ones that count
  missing: Field[];                 // required ones still empty
  gate: boolean;                    // ends with a decision
  decision: StageDecision;
}

/** Every stage, with its status and what it still needs. Stage 1 is the intake decision. */
export function workflowOf(p: Proposal, viewer: ViewerSfas = null): StageInfo[] {
  const cur = isPending(p) ? 1 : stageNumber(p.Stage);
  return current.stages.map((s) => {
    const base = { no: s.no, name: s.label, title: s.title, about: s.about, decision: s.decision };
    if (s.no === 1) {
      return { ...base, status: isPending(p) ? "current" : "done", fields: [], required: new Set(), missing: [], gate: false, decision: "none" } as StageInfo;
    }
    const applies = stageApplies(s, p);
    const fields = applies ? stageFields(s, p) : [];
    const required = new Set(s.fields.filter((f) => f.required).map((f) => f.name));
    const status: StageStatus = !applies ? "na" : s.no < cur ? "done" : s.no === cur ? "current" : "upcoming";
    return { ...base, rule: s, status, fields, required, gate: s.gate,
      missing: fields.filter((f) => required.has(f.name) && !fieldFilled(f, p, viewer)) };
  });
}

/** The next stage this proposal goes through after `from`, skipping the ones that don't apply. */
export function nextStage(p: Proposal, from: number): StageInfo | undefined {
  return workflowOf(p).find((s) => s.no > from && s.status !== "na");
}

/** Stages before the current one that still have empty required fields (the amber dots). */
export function earlierGaps(p: Proposal, viewer: ViewerSfas = null): StageInfo[] {
  return workflowOf(p, viewer).filter((s) => s.status === "done" && s.no > 1 && s.missing.length);
}

/** The Tracker's "Next step": what the proposal needs now. */
export type NextStepKey = "intake" | "closed" | "work" | "gate" | "ready" | "complete";
export function nextStepOf(p: Proposal, viewer: ViewerSfas = null): { key: NextStepKey; missing: number; label: string } {
  if (isPending(p)) return { key: "intake", missing: 0, label: "Intake decision" };
  if (isArchived(p) || p.Status !== "Active") return { key: "closed", missing: 0, label: "—" };
  const all = workflowOf(p, viewer);
  const cur = all.find((s) => s.status === "current");
  const missing = cur?.missing.length ?? 0;
  if (missing) return { key: "work", missing, label: `${missing} left` };
  if (cur?.gate) return { key: "gate", missing, label: "Decision needed" };
  if (!nextStage(p, stageNumber(p.Stage))) return { key: "complete", missing, label: "Complete" };
  return { key: "ready", missing, label: "Ready to advance" };
}

/** Labels for the database's next_step codes (the Tracker reads them from there). */
export function nextStepLabel(key: Value | undefined, missing: Value | undefined): string {
  switch (key) {
    case "intake": return "Intake decision";
    case "work": return `${Number(missing) || 0} left`;
    case "gate": return "Decision needed";
    case "ready": return "Ready to advance";
    case "complete": return "Complete";
    default: return "—";
  }
}

/** Who can send a proposal back to an earlier stage: the core team, and the managers of the SFAs it's tagged to. */
export function canSendBack(person: string, p: Proposal, access: Access): boolean {
  if (isCoreTeam(person)) return true;
  const rule = PEOPLE[person].sees;
  if (typeof rule !== "object" || rule["Work Type"]) return false; // SFA managers only
  const mine = access[person] ?? rule.SFA;
  return asList(p.SFA).some((s) => mine.includes(s));
}

// --- What the database needs from the app's field definitions ----------------------

function hash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** The field rules the database's checks use (synced by the app when they change). The stages themselves are OSDI's
 * and live in the database (settings.workflow_def), edited on the Workflow page. */
export function workflowMeta() {
  const body = {
    core_team: CORE_TEAM,
    // for the database's role checks: what a proposer may edit, and what only the core team may change
    proposal_fields: FIELDS.filter((f) => f.group === "proposal").map((f) => f.name),
    core_only_fields: FIELDS.filter((f) => f.coreOnly).map((f) => f.name),
    blank: NOT_YET_VALUES,
    // which fields a stage may ask for, and when each applies (work types; an SFA it's tagged to)
    fields: Object.fromEntries(FIELDS.filter(stageField).map((f) => [f.name, { workTypes: f.appliesTo ?? null, sfa: f.forSfa ?? null }])),
  };
  return { version: hash(JSON.stringify(body)), ...body };
}

/** Fields a stage can ask for: OSDI's own, plus the proposer's that OSDI keeps up to date after intake. */
export const stageField = (f: Field) => f.group === "evaluation" && f.type !== "score" || !!f.osdiMaintains;

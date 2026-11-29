// What screens can ask the data layer for (queries, pages, stats, activity) and the Backend interface both backends
// implement, plus the filter and sort names the tables use.
import seedData from "../seed.json";
import seedFiles from "../seed-files.json";
import { FIELDS, WorkflowDef } from "../config";
import { Access, ListsState, Proposal, Value, Visibility } from "../logic";
import { earlierGaps, stages, workflowOf } from "../workflow-rules";
import { Prefs } from "./prefs";

export const SEED = seedData as unknown as Proposal[];
export const SEED_FILES = seedFiles as unknown[];
export const FILES_BUCKET = "proposal-files";

// --- What screens can ask for -------------------------------------------------

export interface Sort { col: string; dir: 1 | -1 }
/** "reviewed" = active and closed together, never Pending (the same rule as count()) */
export type Phase = "intake" | "active" | "archive" | "reviewed";

export interface PageQuery {
  vis: Visibility;
  phase: Phase | null;                   // null = every phase (My Proposals)
  picked: Record<string, string[]>;      // filter field -> allowed values
  search: string;
  sort: Sort;
  page: number;                          // from 0
  pageSize: number;
  prioritySfa?: string;                  // whose SFA Priority the "SFA Priority" column, sort and filter use
  submittedBy?: string;                  // only what this person submitted (Submitted By)
}

export interface Page { rows: Proposal[]; total: number }

export interface Stats {
  byStatus: Record<string, number>;
  bySfaStatus: { sfa: string; status: string; n: number }[];
  activeByStage: { stage: string; n: number }[];
  activeBudget: number;
}

// "prefs": someone saved a personal setting (in another browser); every open copy re-reads that person's settings
export type Change = { scope: "proposals" | "settings" | "everything" | "prefs"; inserted?: Proposal };

/** One line of a proposal's Activity Log. */
export interface Activity {
  id: number;
  at: string;
  actor: string | null;
  action: "submitted" | "edited" | "intake_accepted" | "intake_denied" | "returned_to_intake" | "stage_advanced"
    | "gate_deferred" | "gate_rejected" | "sent_back" | "completed" | "reopened" | "ranked" | "rank_shifted" | "rank_released"
    | "stage_renamed" | "file_added" | "file_removed" | "gate_archived";
  note: string | null;
  changes: Record<string, { from: Value; to: Value }> | null;
}

/** Moving a proposal along: to the next stage (with a gate decision at a gate), or back to an earlier one. */
export interface Advance { gateDecision?: string; note?: string; skipReason?: string; conditions?: string }

/** What Tasks asks for: the core team's (intake, and gates waiting for OSDI Priority) or an SFA manager's. */
export type QueueQuery = { kind: "core" } | { kind: "manager"; sfas: string[] };
export interface QueueItems { intake: Proposal[]; osdiPriority: Proposal[]; mine: Proposal[] }

/** A file or link on a proposal ("Files & links"). */
export interface ProposalFile {
  id: number; kind: "file" | "link"; name: string; url: string | null; path: string | null; mime: string | null;
  size: number | null; added_by: string; added_at: string; shared: boolean;
}

export interface WorkflowSaved { version: number; relabeled: number; moved: number }
export interface WorkflowVersion { version: number; actor: string | null; at: string; note: string | null }

/** One SFA's ranking: its active proposals (how many) and the ranked ones, in order. */
export interface SfaRanks { active: number; ranked: { id: number; rank: number }[] }

export type IntakeDecision =
  | { accept: true; sfas: string[]; notes: string }
  | { accept: false; status: "Rejected" | "Future Potential"; reason: string; notes: string };

export interface Backend {
  live: boolean;
  page(q: PageQuery): Promise<Page>;
  get(id: number): Promise<Proposal | null>;
  activity(id: number): Promise<Activity[]>;
  stats(vis: Visibility): Promise<Stats>;
  count(vis: Visibility): Promise<number>;       // reviewed proposals (not in Intake) this person sees
  intakeCount(): Promise<number>;
  latest(n: number): Promise<Proposal[]>;
  access(): Promise<Access>;
  lists(): Promise<ListsState>;
  subscribe(onChange: (change: Change) => void): () => void;
  insert(record: Record<string, Value>): Promise<number>;
  update(id: number, changes: Record<string, Value>, actor: string): Promise<void>;
  decideIntake(id: number, actor: string, d: IntakeDecision, extra: Record<string, Value>): Promise<void>;
  returnToIntake(id: number, actor: string, note: string): Promise<void>;
  advanceStage(id: number, actor: string, a: Advance): Promise<void>;
  reopen(id: number, actor: string, reason: string): Promise<void>;
  queue(q: QueueQuery): Promise<QueueItems>;
  sendBack(id: number, actor: string, stage: number, reason: string): Promise<void>;
  workflowVersion(): Promise<string | null>;        // the field rules the database has (workflow_meta)
  syncWorkflow(): Promise<void>;
  workflowDef(): Promise<WorkflowDef | null>;        // OSDI's stages
  initWorkflow(def: WorkflowDef): Promise<void>;
  saveWorkflow(def: WorkflowDef, actor: string, moves: Record<string, string>, note: string): Promise<WorkflowSaved>;
  stageCounts(): Promise<Record<string, number>>;
  workflowHistory(): Promise<WorkflowVersion[]>;
  setAccess(access: Access): Promise<void>;
  setLists(lists: ListsState): Promise<void>;
  reset(): Promise<void>;
  sfaRanks(sfa: string): Promise<SfaRanks>;
  setRank(id: number, sfa: string, rank: number | null, actor: string): Promise<number>;
  files(id: number, actor: string): Promise<ProposalFile[]>;
  addFile(id: number, actor: string, file: Blob, name: string, mime: string, shared: boolean): Promise<void>;
  addLink(id: number, actor: string, title: string, url: string, shared: boolean): Promise<void>;
  removeFile(fileId: number, actor: string): Promise<void>;
  fileUrl(path: string): Promise<string>;
  prefs(person: string): Promise<Prefs>;
  setPref(person: string, key: string, value: unknown): Promise<void>;   // null = back to the default
}

/** Table columns that can be sorted, and the indexed database column behind each. */
export const SORT_COLUMNS: Record<string, string> = {
  ID: "id", Title: "title", Status: "status", Stage: "stage_no", "Work Type": "work_type",
  "Sponsor Area / Target": "sponsor_area", "Principal Investigator": "pi", "Submitted By": "submitted_by", "Date Entered": "date_entered",
  "Last Updated": "updated_at", "Requested Budget": "requested_budget", "Working Budget": "working_budget",
  "Approved Budget": "approved_budget", "Budget Used to Date": "budget_used", "Requested Start": "requested_start",
  "Requested Delivery": "requested_delivery", "Planned Start": "planned_start", "Planned Delivery": "planned_delivery",
  "Strategic Score": "score", "Push/Pull": "pull_rank", "SFA Priority": "sfa_priority", "OSDI Priority": "osdi_priority",
  "Last Gate Decision": "last_gate", "Archive Reason": "archive_reason", "Budget Source": "budget_source",
  "AO or Directed": "ao_directed", Maturity: "maturity", "Days in stage": "stage_entered_at",
};
export const FILTER_COLUMNS: Record<string, string> = {
  Status: "status", Stage: "stage", "Work Type": "work_type", "Sponsor Area / Target": "sponsor_area",
  "AO or Directed": "ao_directed", "Budget Source": "budget_source", "Push/Pull": "push_pull",
};
/** Filters on list fields: a proposal matches if it has any of the picked values. */
export const LIST_FILTER_COLUMNS: Record<string, string> = { SFA: "sfas", Capabilities: "capabilities" };
export const OVER_BUDGET_FILTER = "Budget";
export const OVER_BUDGET = "Over budget";
export const PRIORITY_FILTER = "SFA Priority";
export const TOP_3 = "Top 3";
export const RANKED = "Ranked";
export const NOT_RANKED = "Not ranked";
export const PRIORITY_OPTIONS = [TOP_3, RANKED, NOT_RANKED];
/** Budget Source's "no value" filter option. A reserved word: Lists refuses an option with this name. */
export const NOT_SET = "Not set";
/** Fields whose filter offers "Not set" */
export const NOT_SET_FIELDS = ["Budget Source"];
export const quoted = (v: string) => `"${v.replace(/["\\]/g, (c) => "\\" + c)}"`;
export const NOT_SET_REFUSED = `"${NOT_SET}" is reserved: the filters use it to mean "no value". Pick another name.`;
/** The column that holds one SFA's priority (one per SFA, computed by the database). */
export const priorityColumn = (sfa: string) => `sfa_priority_${sfa.toLowerCase()}`;
/** Stages that end with a gate decision: the Core Team's to make (Sanctioning / Approval). */
export const coreGateStages = () => stages().filter((s) => s.decision === "gate").map((s) => s.no);
/** At a gate, a manager's queue keeps a proposal only for work that's theirs: the decision and Core-only fields
 * (OSDI Priority) are the Core Team's. */
export const notCoreGate = (p: Proposal) => {
  if (!coreGateStages().includes(parseInt(String(p.Stage), 10))) return true;
  const cur = workflowOf(p).find((s) => s.status === "current");
  const theirs = (cur?.missing ?? []).filter((f) => !FIELDS.find((x) => x.name === f.name)?.coreOnly);
  return theirs.length > 0 || earlierGaps(p).length > 0;
};
export const NEXT_STEP_FILTER = "Next step";
export const READY = "Ready to advance";
export const NEEDS_WORK = "Has missing info";

/** When a proposal reached its current stage (the database's stage_entered_at, carried on each row read; never saved). */
export const STAGE_ENTERED = "Stage Entered At";
export const daysAgo = (iso: string) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86_400_000));


export const isSortable = (column: string) => column in SORT_COLUMNS;

export const nothingVisible = (vis: Visibility) => (vis.sfas !== null && vis.sfas.length === 0)
  || (vis.workTypes !== null && vis.workTypes.length === 0);

export function withoutId({ ID: _id, ...rest }: Proposal): Record<string, Value> {
  return rest;
}

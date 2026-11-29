// DATA - where proposals live and how screens get them.
//
// The database does the work: every screen asks only for what it shows (one page of a table, one proposal,
// or the dashboard's counts), so it stays fast with any number of proposals. TanStack Query caches each answer.
// When anyone changes anything, Supabase's live feed tells every open screen, and only the queries on
// screen are fetched again (at most about three times a second, however many changes arrive).
// Without Supabase configured, the same queries run against an in-memory copy in this browser.
import { useEffect, useRef } from "react";
import { QueryClient, keepPreviousData, useQuery } from "@tanstack/react-query";
import { createClient } from "@supabase/supabase-js";
import seedData from "./seed.json";
import seedFiles from "./seed-files.json";
import { HAS_BACKEND, SUPABASE_ANON_KEY, SUPABASE_URL } from "./supabase-config";
import { DEMO_FEATURES } from "./flags";
import { worstCaseData } from "./dev/worst-case";
import {
  AUTHORIZATION_PATHS, DEFAULT_WORKFLOW, FIELDS, GATE_CORE_ONLY, GATE_DECISIONS, INTAKE_ACCEPTED, INTAKE_DENIED, INTAKE_PENDING,
  ListName, NOT_SELECTED, OTHER_OUTCOME, PENDING_INTAKE, PIPR_DEFAULTS, SFAS, TRACKER_COLUMNS, WorkflowDef, stageLabel,
} from "./config";
import {
  Access, FormError, ListsState, Proposal, Value, Visibility, asList, checkRequired, checkValues, defaultAccess, isArchived,
  isCoreTeam, isFinished, isOverBudget, isPending, matchesSearch, matchesVisibility, normalizeLists, sameValue, strategicScore, todayIso,
  workingOrRequested, isPerSfa, sfaValue, submitterOf,
} from "./logic";
import {
  canSendBack, earlierGaps, firstWorkStage, lastStageNo, nextStage, nextStepLabel, nextStepOf, setWorkflow, stageName, stages,
  workflowDef, workflowMeta, workflowOf,
} from "./workflow-rules";

const SEED = seedData as unknown as Proposal[];
const SEED_FILES = seedFiles as unknown[];
const FILES_BUCKET = "proposal-files";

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
type Change = { scope: "proposals" | "settings" | "everything" | "prefs"; inserted?: Proposal };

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

/** What My queue asks for: the core team's (intake, and gates waiting for OSDI Priority) or an SFA manager's. */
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

interface Backend {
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
const SORT_COLUMNS: Record<string, string> = {
  ID: "id", Title: "title", Status: "status", Stage: "stage_no", "Work Type": "work_type",
  "Sponsor Area / Target": "sponsor_area", "Principal Investigator": "pi", "Submitted By": "submitted_by", "Date Entered": "date_entered",
  "Last Updated": "updated_at", "Requested Budget": "requested_budget", "Working Budget": "working_budget",
  "Approved Budget": "approved_budget", "Budget Used to Date": "budget_used", "Requested Start": "requested_start",
  "Requested Delivery": "requested_delivery", "Planned Start": "planned_start", "Planned Delivery": "planned_delivery",
  "Strategic Score": "score", "Push/Pull": "pull_rank", "SFA Priority": "sfa_priority", "OSDI Priority": "osdi_priority",
  "Last Gate Decision": "last_gate", "Archive Reason": "archive_reason", "Budget Source": "budget_source",
  "AO or Directed": "ao_directed", Maturity: "maturity", "Days in stage": "stage_entered_at",
};
const FILTER_COLUMNS: Record<string, string> = {
  Status: "status", Stage: "stage", "Work Type": "work_type", "Sponsor Area / Target": "sponsor_area",
  "AO or Directed": "ao_directed", "Budget Source": "budget_source", "Push/Pull": "push_pull",
};
/** Filters on list fields: a proposal matches if it has any of the picked values. */
const LIST_FILTER_COLUMNS: Record<string, string> = { SFA: "sfas", Capabilities: "capabilities" };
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
const quoted = (v: string) => `"${v.replace(/["\\]/g, (c) => "\\" + c)}"`;
export const NOT_SET_REFUSED = `"${NOT_SET}" is reserved: the filters use it to mean "no value". Pick another name.`;
/** The column that holds one SFA's priority (one per SFA, computed by the database). */
const priorityColumn = (sfa: string) => `sfa_priority_${sfa.toLowerCase()}`;
/** Stages that end with a gate decision: the Core Team's to make (Sanctioning / Approval). */
const coreGateStages = () => stages().filter((s) => s.decision === "gate").map((s) => s.no);
/** At a gate, a manager's queue keeps a proposal only for work that's theirs: the decision and Core-only fields
 * (OSDI Priority) are the Core Team's. */
const notCoreGate = (p: Proposal) => {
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
const daysAgo = (iso: string) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86_400_000));


export const isSortable = (column: string) => column in SORT_COLUMNS;

const nothingVisible = (vis: Visibility) => (vis.sfas !== null && vis.sfas.length === 0)
  || (vis.workTypes !== null && vis.workTypes.length === 0);

function withoutId({ ID: _id, ...rest }: Proposal): Record<string, Value> {
  return rest;
}

// --- Supabase -----------------------------------------------------------------

function supabaseBackend(): Backend {
  const db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  let liveChannel: ReturnType<typeof db.channel> | null = null;   // the live feed, once subscribed
  const check = <T extends { error: { message: string } | null }>(result: T): T => {
    if (result.error) throw new Error(result.error.message);
    return result;
  };
  // Each row also carries the workflow status the database keeps (for the Tracker's "Next step" and "Days in stage")
  const ROW = "id, data, next_step, missing_count, stage_entered_at";
  type Row = { id: unknown; data: unknown; next_step?: string | null; missing_count?: number | null; stage_entered_at?: string | null };
  const toProposal = (row: Row): Proposal => ({
    ...(row.data as Record<string, Value>),
    ID: Number(row.id),
    ...(row.next_step !== undefined ? { "Next step": nextStepLabel(row.next_step, row.missing_count) } : {}),
    ...(row.stage_entered_at ? { "Days in stage": daysAgo(row.stage_entered_at), [STAGE_ENTERED]: row.stage_entered_at } : {}),
  });

  // The visibility rules, as a query on the indexed columns
  type Filterable<Q> = {
    in(column: string, values: string[]): Q; eq(column: string, value: unknown): Q;
    neq(column: string, value: unknown): Q; overlaps(column: string, values: string[]): Q;
  };
  function visibleOnly<Q extends Filterable<Q>>(query: Q, vis: Visibility): Q {
    if (vis.pi !== null) query = query.eq("pi", vis.pi);
    if (vis.sfas) query = query.overlaps("sfas", vis.sfas);
    if (vis.workTypes) query = query.in("work_type", vis.workTypes);
    return query;
  }
  async function setting<T>(key: string): Promise<T | undefined> {
    const result = check(await db.from("settings").select("value").eq("key", key).maybeSingle());
    return result.data?.value as T | undefined;
  }

  return {
    live: true,
    async page(q) {
      if (nothingVisible(q.vis)) return { rows: [], total: 0 };
      let query = visibleOnly(db.from("proposals").select(ROW, { count: "exact" }), q.vis);
      if (q.phase === "reviewed") query = query.neq("phase", "intake");
      else if (q.phase) query = query.eq("phase", q.phase);
      if (q.submittedBy) query = query.eq("submitted_by", q.submittedBy);
      for (const [field, values] of Object.entries(q.picked)) {
        if (!values.length) continue;
        if (NOT_SET_FIELDS.includes(field) && values.includes(NOT_SET)) {
          // "Not set": no value (null or empty), or any of the other picked values
          const col = FILTER_COLUMNS[field];
          const rest = values.filter((v) => v !== NOT_SET);
          query = query.or([`${col}.is.null`, `${col}.eq.""`, ...(rest.length ? [`${col}.in.(${rest.map(quoted).join(",")})`] : [])].join(","));
        } else if (field === NEXT_STEP_FILTER) {
          if (values.includes(READY) && values.includes(NEEDS_WORK)) query = query.or("ready.eq.true,needs_work.eq.true");
          else query = query.eq(values.includes(READY) ? "ready" : "needs_work", true);
        } else if (field === PRIORITY_FILTER) {
          // the chosen SFA's ranking: its Top 3, everything it ranked, or what it hasn't (among proposals tagged to it)
          const col = priorityColumn(q.prioritySfa ?? SFAS[0]);
          if (values.includes(NOT_RANKED) && values.length > 1) continue;
          if (values.includes(NOT_RANKED)) query = query.is(col, null).overlaps("sfas", [q.prioritySfa ?? SFAS[0]]);
          else if (values.includes(RANKED)) query = query.not(col, "is", null);
          else query = query.lte(col, 3);
        } else if (field === OVER_BUDGET_FILTER) query = query.eq("over_budget", true);
        else if (LIST_FILTER_COLUMNS[field]) query = query.overlaps(LIST_FILTER_COLUMNS[field], values);
        else query = query.in(FILTER_COLUMNS[field], values);
      }
      const search = q.search.trim().toLowerCase();
      if (search) query = query.ilike("search_text", `%${search.replace(/[\\%_]/g, (c) => "\\" + c)}%`);
      const from = q.page * q.pageSize;
      // "Days in stage" counts up from stage_entered_at, so its order runs the other way
      const flip = q.sort.col === "Days in stage" ? -1 : 1;
      const sortColumn = q.sort.col === "SFA Priority" ? priorityColumn(q.prioritySfa ?? SFAS[0]) : SORT_COLUMNS[q.sort.col];
      const result = await query
        .order(sortColumn, { ascending: q.sort.dir * flip === 1, nullsFirst: false })
        .order("id", { ascending: false })
        .range(from, from + q.pageSize - 1);
      // A page past the end (the list just shrank) isn't an error: no rows, and the screen moves back
      if (result.error?.code === "PGRST103") return { rows: [], total: 0 };
      check(result);
      return { rows: (result.data ?? []).map(toProposal), total: result.count ?? 0 };
    },
    async get(id) {
      const result = check(await db.from("proposals").select(ROW).eq("id", id).maybeSingle());
      return result.data ? toProposal(result.data) : null;
    },
    async activity(id) {
      const result = check(await db.from("proposal_activity").select("id, at, actor, action, note, changes")
        .eq("proposal_id", id).order("at", { ascending: false }).order("id", { ascending: false }).limit(200));
      return (result.data ?? []) as Activity[];
    },
    async stats(vis) {
      if (nothingVisible(vis)) return { byStatus: {}, bySfaStatus: [], activeByStage: [], activeBudget: 0 };
      const result = check(await db.rpc("proposal_stats", { p_sfas: vis.sfas, p_work_types: vis.workTypes, p_pi: vis.pi }));
      const data = result.data as {
        by_status: Stats["byStatus"]; by_sfa_status: Stats["bySfaStatus"]; active_by_stage: Stats["activeByStage"]; active_budget: number;
      };
      return { byStatus: data.by_status, bySfaStatus: data.by_sfa_status, activeByStage: data.active_by_stage, activeBudget: Number(data.active_budget) };
    },
    async count(vis) {
      if (nothingVisible(vis)) return 0;
      const result = check(await visibleOnly(db.from("proposals").select("id", { count: "exact", head: true }), vis).neq("phase", "intake"));
      return result.count ?? 0;
    },
    async intakeCount() {
      const result = check(await db.from("proposals").select("id", { count: "exact", head: true }).eq("phase", "intake"));
      return result.count ?? 0;
    },
    async latest(n) {
      const result = check(await db.from("proposals").select(ROW).order("id", { ascending: false }).limit(n));
      return (result.data ?? []).map(toProposal);
    },
    async access() {
      return { ...defaultAccess(), ...((await setting<Access>("access")) ?? {}) };
    },
    async lists() {
      return normalizeLists(await setting<unknown>("lists"));
    },
    subscribe(onChange) {
      let connectedBefore = false;
      const channel = db.channel("osdi-live")
        .on("postgres_changes", { event: "*", schema: "public", table: "proposals" }, (event) => onChange({
          scope: "proposals",
          inserted: event.eventType === "INSERT" ? toProposal(event.new as { id: unknown; data: unknown }) : undefined,
        }))
        .on("postgres_changes", { event: "*", schema: "public", table: "settings" }, () => onChange({ scope: "settings" }))
        // Personal settings travel as a broadcast message (no table change needed): "person X saved a setting"
        .on("broadcast", { event: "prefs" }, () => onChange({ scope: "prefs" }))
        .subscribe((status) => {
          // Back after a dropped connection (a laptop waking up): catch up on anything missed
          if (status === "SUBSCRIBED" && connectedBefore) onChange({ scope: "everything" });
          if (status === "SUBSCRIBED") connectedBefore = true;
        });
      liveChannel = channel;
      return () => { if (liveChannel === channel) liveChannel = null; db.removeChannel(channel); };
    },
    async insert(record) {
      const result = check(await db.from("proposals").insert({ data: record }).select("id").single());
      return Number(result.data!.id);
    },
    async update(id, changes, actor) {
      check(await db.rpc("update_proposal", { p_id: id, p_changes: changes, p_actor: actor }));
    },
    async decideIntake(id, actor, d, extra) {
      check(await db.rpc("decide_intake", d.accept
        ? { p_id: id, p_actor: actor, p_accept: true, p_sfas: d.sfas, p_note: d.notes, p_extra: extra }
        : { p_id: id, p_actor: actor, p_accept: false, p_status: d.status, p_reason: d.reason, p_note: d.notes, p_extra: extra }));
    },
    async returnToIntake(id, actor, note) {
      check(await db.rpc("return_to_intake", { p_id: id, p_actor: actor, p_note: note }));
    },
    async advanceStage(id, actor, a) {
      check(await db.rpc("advance_stage", {
        p_id: id, p_actor: actor, p_gate_decision: a.gateDecision ?? null, p_note: a.note ?? null, p_skip_reason: a.skipReason ?? null,
        p_conditions: a.conditions ?? null,
      }));
    },
    async reopen(id, actor, reason) {
      check(await db.rpc("reopen_proposal", { p_id: id, p_actor: actor, p_reason: reason }));
    },
    async queue(q) {
      const rows = (r: { data: unknown }) => ((r.data ?? []) as Row[]).map(toProposal);
      if (q.kind === "core") {
        const [intake, osdi] = await Promise.all([
          db.from("proposals").select(ROW).eq("phase", "intake").order("id").limit(200),
          db.from("proposals").select(ROW).eq("phase", "active").in("stage_no", coreGateStages())
            .order("updated_at", { ascending: false }).limit(200),
        ]);
        return { intake: rows(check(intake)), osdiPriority: rows(check(osdi)), mine: [] };
      }
      if (!q.sfas.length) return { intake: [], osdiPriority: [], mine: [] };
      const mine = check(await db.from("proposals").select(ROW).eq("phase", "active").overlaps("sfas", q.sfas)
        .or("ready.eq.true,needs_work.eq.true").order("updated_at", { ascending: false }).limit(300));
      return { intake: [], osdiPriority: [], mine: rows(mine).filter(notCoreGate) };
    },
    async sendBack(id, actor, stage, reason) {
      check(await db.rpc("send_back_stage", { p_id: id, p_actor: actor, p_stage: stage, p_reason: reason }));
    },
    async workflowVersion() {
      return (await setting<{ version?: string }>("workflow_meta"))?.version ?? null;
    },
    async syncWorkflow() {
      check(await db.rpc("sync_workflow", { p_workflow: workflowMeta() }));
    },
    async workflowDef() {
      return (await setting<WorkflowDef>("workflow_def")) ?? null;
    },
    async initWorkflow(def) {
      check(await db.rpc("init_workflow", { p_default: def }));
    },
    async saveWorkflow(def, actor, moves, note) {
      const result = check(await db.rpc("save_workflow", { p_def: def, p_actor: actor, p_moves: moves, p_note: note || null }));
      return result.data as WorkflowSaved;
    },
    async stageCounts() {
      return (check(await db.rpc("stage_counts")).data ?? {}) as Record<string, number>;
    },
    async workflowHistory() {
      const result = check(await db.from("workflow_history").select("version, actor, at, note").order("id", { ascending: false }).limit(20));
      return (result.data ?? []) as WorkflowVersion[];
    },
    async setAccess(access) {
      check(await db.from("settings").upsert({ key: "access", value: access }));
    },
    async setLists(lists) {
      check(await db.from("settings").upsert({ key: "lists", value: lists }));
    },
    async reset() {
      check(await db.rpc("reset_demo", { seed: SEED.map(withoutId), access: defaultAccess(), lists: null, workflow: DEFAULT_WORKFLOW, files: SEED_FILES }));
    },
    async sfaRanks(sfa) {
      const col = priorityColumn(sfa);
      const result = check(await db.from("proposals").select(`id, ${col}`).eq("status", "Active").contains("sfas", [sfa]).limit(5000));
      const rows = (result.data ?? []) as unknown as Record<string, unknown>[];
      return {
        active: rows.length,
        ranked: rows.filter((r) => r[col] !== null).map((r) => ({ id: Number(r.id), rank: Number(r[col]) })).sort((a, b) => a.rank - b.rank),
      };
    },
    async setRank(id, sfa, rank, actor) {
      const result = check(await db.rpc("set_sfa_rank", { p_id: id, p_sfa: sfa, p_rank: rank, p_actor: actor }));
      return Number((result.data as { moved?: number } | null)?.moved ?? 0);
    },
    async files(id, actor) {
      return (check(await db.rpc("list_files", { p_id: id, p_actor: actor })).data ?? []) as ProposalFile[];
    },
    async addFile(id, actor, file, name, mime, shared) {
      // 1. the database checks who, how many, the type and size, and reserves a path; 2. upload to exactly that path
      // (the storage policy allows nothing else); 3. the database checks it arrived and logs it
      const slot = check(await db.rpc("add_file", { p_id: id, p_actor: actor, p_name: name, p_size: file.size, p_mime: mime, p_shared: shared }))
        .data as { id: number; path: string };
      const upload = await db.storage.from(FILES_BUCKET).upload(slot.path, file, { contentType: mime, upsert: false });
      if (upload.error) {
        await db.rpc("remove_file", { p_file: slot.id, p_actor: actor });  // free the place it held
        throw new Error(`Couldn't upload "${name}": ${upload.error.message}`);
      }
      check(await db.rpc("confirm_file", { p_file: slot.id, p_actor: actor }));
    },
    async addLink(id, actor, title, url, shared) {
      check(await db.rpc("add_link", { p_id: id, p_actor: actor, p_title: title, p_url: url, p_shared: shared }));
    },
    async removeFile(fileId, actor) {
      const path = check(await db.rpc("remove_file", { p_file: fileId, p_actor: actor })).data as string | null;
      // the sample files stay (Reset demo data puts them back); anything uploaded is deleted from storage
      if (path && !path.startsWith("samples/")) await db.storage.from(FILES_BUCKET).remove([path]);
    },
    async fileUrl(path) {
      const result = await db.storage.from(FILES_BUCKET).createSignedUrl(path, 120);   // a short-lived link
      if (result.error || !result.data) throw new Error(result.error?.message ?? "Couldn't open the file.");
      return result.data.signedUrl;
    },
    async prefs(person) {
      const result = check(await db.from("user_prefs").select("key, value").eq("person", person));
      return Object.fromEntries((result.data ?? []).map((r: { key: string; value: unknown }) => [r.key, r.value]));
    },
    async setPref(person, key, value) {
      if (value === null) check(await db.from("user_prefs").delete().eq("person", person).eq("key", key));
      else check(await db.from("user_prefs").upsert({ person, key, value, updated_at: new Date().toISOString() }));
      // Tell other open copies (other computers, other browsers) to re-read this person's settings, so a change such
      // as the Appearance shows there at once, not only after a reload
      liveChannel?.send({ type: "broadcast", event: "prefs", payload: { person, key } }).catch(() => { /* they catch up on reload */ });
    },
  };
}

// --- In-memory (no Supabase configured): the same queries over an array -------

const PULL_RANK: Record<string, number> = { "Strong pull": 1, "Weak pull": 2, "Weak push": 3, "Strong push": 4 };
const phaseOf = (p: Proposal): Phase => (isPending(p) ? "intake" : isArchived(p) ? "archive" : "active");
const LOCKED_AFTER_INTAKE = ["Requested Budget", "Requested Start", "Requested Delivery", "Suggested Budget Source"];

/** Like the database's wf_completion: the Outcome recorded at the last stage finishes the proposal. */
function completionOf(p: Record<string, Value>): Record<string, Value> {
  if (parseInt(String(p.Stage), 10) !== lastStageNo() || p.Status !== "Active" || !p.Outcome) return {};
  if (p.Outcome === NOT_SELECTED) return { Status: "Rejected", "Archive Reason": NOT_SELECTED };
  if (p.Outcome === OTHER_OUTCOME && !String(p["Outcome Notes"] ?? "").trim()) {
    throw new FormError('Describe the outcome in Outcome Notes: "Other" needs a note.');
  }
  return { Status: "Completed" };
}

/** What changed, as the database's field_diff() reports it. */
function diffOf(old: Proposal, changes: Record<string, Value>, skip: string[]): Activity["changes"] {
  return Object.fromEntries(Object.entries(changes)
    .filter(([k, v]) => !skip.includes(k) && !sameValue(old[k], v))
    .map(([k, v]) => [k, { from: old[k] ?? null, to: v }]));
}

function localBackend(seed: Proposal[] = SEED): Backend {
  // the sample data has no Submitted By: its submitter was its PI (as the database's trigger fills it in)
  const withSubmitter = (rows: Proposal[]) => rows.map((p) => (p["Submitted By"] ? p : { ...p, "Submitted By": p["Principal Investigator"] ?? null }));
  let proposals: Proposal[] = withSubmitter(structuredClone(seed));
  let access = defaultAccess();
  let lists = normalizeLists(null);
  const prefs = new Map<string, Prefs>();
  let wf: WorkflowDef = structuredClone(DEFAULT_WORKFLOW);
  const history: WorkflowVersion[] = [{ version: 1, actor: "OSDI workflow", at: new Date().toISOString(), note: "Default stages" }];
  let log: (Activity & { proposalId: number })[] = [];
  const addLog = (proposalId: number, entry: Omit<Activity, "id" | "at">) =>
    log.push({ ...entry, proposalId, id: log.length + 1, at: new Date().toISOString() });
  const touched = new Map<number, number>(); // like updated_at: order of changes within a day
  let changeCount = 0;
  const sortKey = (p: Proposal, col: string, sfa = SFAS[0]): Value => {
    const v = col === "ID" ? p.ID : p[col] ?? null;
    if (col === "SFA Priority") return sfaValue(v, sfa);
    if (isPerSfa(v)) return null;
    if (col === "Stage" && v !== null) return parseInt(String(v), 10);
    if (col === "Strategic Score") return strategicScore(p).score;
    if (col === "Maturity") return Number(p.TRL ?? p.CML) || null;
    if (col === "Push/Pull") return PULL_RANK[String(v)] ?? null;
    if (col === "Last Updated" && v) return `${v}|${String(touched.get(p.ID) ?? 0).padStart(9, "0")}`;
    return v === "" || Array.isArray(v) ? null : v;
  };
  const listeners = new Set<(c: Change) => void>();
  const changed = (c: Change) => listeners.forEach((fn) => fn(c));
  // Like the database's workflow columns
  const withWorkflow = (p: Proposal): Proposal => ({
    ...p, "Next step": nextStepOf(p).label, "Days in stage": p["Last Updated"] ? daysAgo(String(p["Last Updated"])) : null,
    [STAGE_ENTERED]: p["Last Updated"] ?? null,   // this copy keeps no stage timestamp: Last Updated stands in, as for "Days in stage"
  });
  const visible = (vis: Visibility) => proposals.filter((p) => matchesVisibility(p, vis)).map(withWorkflow);
  const apply = (id: number, changes: Record<string, Value>, actor: string, action: Activity["action"], note: string | null) => {
    const old = proposals.find((p) => p.ID === id)!;
    const all = { ...changes, "Last Updated": todayIso() };
    proposals = proposals.map((p) => (p.ID === id ? { ...p, ...all } : p));
    touched.set(id, ++changeCount);
    addLog(id, { actor, action, note, changes: diffOf(old, all, ["Last Updated"]) });
    changed({ scope: "proposals" });
  };
  return {
    live: false,
    async page(q) {
      let rows = visible(q.vis);
      if (q.phase === "reviewed") rows = rows.filter((p) => phaseOf(p) !== "intake");
      else if (q.phase) rows = rows.filter((p) => phaseOf(p) === q.phase);
      if (q.submittedBy) rows = rows.filter((p) => submitterOf(p) === q.submittedBy);
      for (const [field, values] of Object.entries(q.picked)) {
        if (!values.length) continue;
        if (NOT_SET_FIELDS.includes(field) && values.includes(NOT_SET)) {
          const blank = (v: Value | undefined) => v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length);
          rows = rows.filter((p) => blank(p[field]) || asList(p[field]).some((v) => values.includes(v)));
        } else if (field === NEXT_STEP_FILTER) {
          rows = rows.filter((p) => {
            const step = nextStepOf(p);
            return (values.includes(READY) && ["ready", "gate"].includes(step.key))
              || (values.includes(NEEDS_WORK) && (step.missing > 0 || earlierGaps(p).length > 0));
          });
        } else if (field === PRIORITY_FILTER) {
          const sfa = q.prioritySfa ?? SFAS[0];
          const rank = (p: Proposal) => sfaValue(p["SFA Priority"], sfa);
          if (values.includes(NOT_RANKED) && values.length > 1) continue;
          rows = rows.filter((p) => values.includes(NOT_RANKED) ? rank(p) === null && asList(p.SFA).includes(sfa)
            : values.includes(RANKED) ? rank(p) !== null : (rank(p) ?? 99) <= 3);
        } else {
          rows = field === OVER_BUDGET_FILTER ? rows.filter(isOverBudget) : rows.filter((p) => asList(p[field]).some((v) => values.includes(v)));
        }
      }
      if (q.search.trim()) rows = rows.filter((p) => matchesSearch(p, q.search.trim()));
      rows = [...rows].sort((a, b) => {
        const x = sortKey(a, q.sort.col, q.prioritySfa), y = sortKey(b, q.sort.col, q.prioritySfa);
        if (x !== y) {
          if (x === null) return 1;
          if (y === null) return -1;
          return (x < y ? -1 : 1) * q.sort.dir;
        }
        return b.ID - a.ID;
      });
      const from = q.page * q.pageSize;
      return { rows: structuredClone(rows.slice(from, from + q.pageSize)), total: rows.length };
    },
    async get(id) {
      const p = proposals.find((x) => x.ID === id);
      return p ? structuredClone(withWorkflow(p)) : null;
    },
    async activity(id) {
      return structuredClone(log.filter((a) => a.proposalId === id).reverse());
    },
    async stats(vis) {
      const rows = visible(vis).filter((p) => phaseOf(p) !== "intake");
      const active = rows.filter((p) => p.Status === "Active");
      const byStatus: Record<string, number> = {};
      const pairs = new Map<string, { sfa: string; status: string; n: number }>();
      rows.forEach((p) => {
        byStatus[String(p.Status)] = (byStatus[String(p.Status)] ?? 0) + 1;
        asList(p.SFA).filter((s) => !vis.sfas || vis.sfas.includes(s)).forEach((sfa) => {
          const k = `${sfa}|${p.Status}`;
          pairs.set(k, { sfa, status: String(p.Status), n: (pairs.get(k)?.n ?? 0) + 1 });
        });
      });
      const stages = new Map<string, number>();
      active.forEach((p) => stages.set(String(p.Stage), (stages.get(String(p.Stage)) ?? 0) + 1));
      return {
        byStatus,
        bySfaStatus: [...pairs.values()],
        activeByStage: [...stages].map(([stage, n]) => ({ stage, n })),
        activeBudget: active.reduce((sum, p) => sum + (workingOrRequested(p) ?? 0), 0),
      };
    },
    async count(vis) { return visible(vis).filter((p) => phaseOf(p) !== "intake").length; },
    async intakeCount() { return proposals.filter((p) => phaseOf(p) === "intake").length; },
    async latest(n) { return structuredClone([...proposals].sort((a, b) => b.ID - a.ID).slice(0, n)); },
    async access() { return structuredClone(access); },
    async lists() { return structuredClone(lists); },
    subscribe(onChange) { listeners.add(onChange); return () => { listeners.delete(onChange); }; },
    async insert(record) {
      const id = Math.max(0, ...proposals.map((p) => p.ID)) + 1;
      proposals.push({ ...record, ID: id });
      touched.set(id, ++changeCount);
      addLog(id, { actor: String(record["Submitted By"] ?? record["Principal Investigator"]), action: "submitted", note: null, changes: null });
      changed({ scope: "proposals", inserted: { ...record, ID: id } });
      return id;
    },
    async update(id, requested, actor) {
      const old = proposals.find((p) => p.ID === id)!;
      const changes = { ...requested };
      if (isFinished(old)) throw new Error("This work item is finished. Reopen it first.");
      if ("Submitted By" in changes && !sameValue(old["Submitted By"], changes["Submitted By"])) {
        throw new Error("Submitted By records who submitted this work item: it can't be changed.");
      }
      if ("Stage" in changes && changes.Stage !== old.Stage) throw new Error("The Stage moves through the Workflow one step at a time.");
      if ("Last Gate Decision" in changes && changes["Last Gate Decision"] !== old["Last Gate Decision"]) {
        throw new Error("Gate decisions are made at the gate stage in the Workflow section.");
      }
      if (!isPending(old)) {
        for (const f of LOCKED_AFTER_INTAKE) {
          if (f in changes && !sameValue(old[f], changes[f])) throw new Error(`${f} is locked after intake.`);
        }
      }
      checkValues({ ...old, ...changes });
      if ("Outcome" in changes && !sameValue(old.Outcome, changes.Outcome)) Object.assign(changes, completionOf({ ...old, ...changes }));
      if ("SFA Priority" in changes && !sameValue(old["SFA Priority"], changes["SFA Priority"])) {
        throw new Error('SFA Priority is a ranking: set it with "Set rank", which moves the others to make room.');
      }
      const diff = diffOf(old, changes, ["Last Updated"]);
      proposals = proposals.map((p) => (p.ID === id ? { ...p, ...changes } : p));
      touched.set(id, ++changeCount);
      if (Object.keys(diff ?? {}).length) addLog(id, { actor, action: "edited", note: null, changes: diff });
      changed({ scope: "proposals" });
    },
    async decideIntake(id, actor, d, extra) {
      const old = proposals.find((p) => p.ID === id)!;
      if (!isPending(old)) throw new Error(`Work ${id} was already decided (${old["Intake Decision"]}).`);
      const decision: Record<string, Value> = d.accept
        ? { "Working Budget": old["Working Budget"] ?? old["Requested Budget"] ?? null,
            "Planned Start": old["Planned Start"] ?? old["Requested Start"] ?? null,
            "Planned Delivery": old["Planned Delivery"] ?? old["Requested Delivery"] ?? null,
            "Budget Source": old["Budget Source"] ?? old["Suggested Budget Source"] ?? null,
            "Intake Decision": INTAKE_ACCEPTED, SFA: d.sfas, Status: "Active", Stage: firstWorkStage().label }
        : { "Intake Decision": INTAKE_DENIED, Status: d.status, "Archive Reason": d.reason.trim() };
      const changes = { ...extra, ...decision, "Intake Decided By": actor, "Intake Date": todayIso(),
        "Intake Notes": d.notes.trim() || null, "Last Updated": todayIso() };
      const diff = diffOf(old, changes, ["Last Updated", "Intake Decided By", "Intake Date", "Intake Notes"]);
      proposals = proposals.map((p) => (p.ID === id ? { ...p, ...changes } : p));
      touched.set(id, ++changeCount);
      addLog(id, { actor, action: d.accept ? "intake_accepted" : "intake_denied", note: d.notes.trim() || null, changes: diff });
      changed({ scope: "proposals" });
    },
    async returnToIntake(id, actor, note) {
      const old = proposals.find((p) => p.ID === id)!;
      const changes: Record<string, Value> = { "Intake Decision": INTAKE_PENDING, Status: PENDING_INTAKE, Stage: stages()[0].label,
        SFA: [], "Last Updated": todayIso() };
      const diff = diffOf(old, changes, ["Last Updated"]);
      proposals = proposals.map((p) => (p.ID === id ? { ...p, ...changes } : p));
      touched.set(id, ++changeCount);
      addLog(id, { actor, action: "returned_to_intake", note: note.trim() || null, changes: diff });
      changed({ scope: "proposals" });
    },
    async advanceStage(id, actor, a) {
      const p = proposals.find((x) => x.ID === id)!;
      if (p["Intake Decision"] !== INTAKE_ACCEPTED || p.Status !== "Active") throw new Error("Only active work that passed intake moves through the stages.");
      const cur = workflowOf(p).find((s) => s.status === "current")!;
      const next = nextStage(p, cur.no);
      const decision = a.gateDecision?.trim();
      if (cur.decision === "gate" && !isCoreTeam(actor)) throw new Error(GATE_CORE_ONLY);
      if (cur.gate && !decision) throw new Error("This stage ends with a decision: record it.");
      if (decision === "Deferred") return apply(id, { "Last Gate Decision": "Deferred" }, actor, "gate_deferred", a.note?.trim() || null);
      if (decision === "Rejected" || decision === "Future Potential") {
        if (!a.note?.trim()) throw new Error("Give an Archive Reason.");
        return apply(id, { "Last Gate Decision": decision, Status: decision, "Archive Reason": a.note.trim() }, actor,
          decision === "Rejected" ? "gate_rejected" : "gate_archived", a.note.trim());
      }
      if (!next) throw new Error("This is the last stage: record the Outcome instead.");
      let note = a.note?.trim() || null;
      if (cur.missing.length) {
        if (!a.skipReason?.trim()) throw new Error(`${cur.missing.length} item(s) still missing at this stage.`);
        note = [note, `Advanced with ${cur.missing.length} item(s) missing: ${cur.missing.map((f) => f.name).join(", ")}. Reason: ${a.skipReason.trim()}`].filter(Boolean).join(" ");
      }
      if (decision === "Approved with conditions" && !a.conditions?.trim()) throw new Error('Write the conditions for "Approved with conditions".');
      const changes: Record<string, Value> = { Stage: next.name, ...(decision === "Proceed" ? { "Last Gate Decision": decision }
        : decision ? { "Last Gate Decision": decision, "Approved Budget": p["Working Budget"] ?? null, "Approved At Stage": p.Stage } : {}),
        ...(decision === "Approved with conditions" ? { Conditions: a.conditions!.trim() } : {}) };
      Object.assign(changes, completionOf({ ...p, ...changes }));
      apply(id, changes, actor, "stage_advanced", note);
    },
    async reopen(id, actor, reason) {
      if (!reason.trim()) throw new Error("Give a reason for reopening it.");
      const p = proposals.find((x) => x.ID === id)!;
      apply(id, { Status: "Active", Outcome: null, ...(p.Status === "Rejected" ? { "Archive Reason": null } : {}) }, actor, "reopened", reason.trim());
    },
    async queue(q) {
      const active = proposals.filter((p) => phaseOf(p) === "active").map(withWorkflow);
      if (q.kind === "core") {
        const core = new Set(coreGateStages());
        return {
          intake: proposals.filter((p) => phaseOf(p) === "intake").map(withWorkflow),
          osdiPriority: active.filter((p) => core.has(parseInt(String(p.Stage), 10))),
          mine: [],
        };
      }
      const step = (p: Proposal) => nextStepOf(p);
      return { intake: [], osdiPriority: [], mine: active.filter((p) => asList(p.SFA).some((s) => q.sfas.includes(s))
        && (["ready", "gate"].includes(step(p).key) || step(p).missing > 0 || earlierGaps(p).length > 0)).filter(notCoreGate) };
    },
    async sendBack(id, actor, stage, reason) {
      const p = proposals.find((x) => x.ID === id)!;
      if (!canSendBack(actor, p, access)) throw new Error(`${actor} can't send this work item back.`);
      if (!reason.trim()) throw new Error("Give a reason for sending it back.");
      apply(id, { Stage: stageName(stage) }, actor, "sent_back", reason.trim());
    },
    async workflowVersion() { return workflowMeta().version; },
    async syncWorkflow() { /* the in-memory copy always uses config.ts's field rules */ },
    async workflowDef() { return structuredClone(wf); },
    async initWorkflow() { /* starts with the default */ },
    async saveWorkflow(def, actor, moves, note) {
      const oldIds = new Map(wf.stages.map((s, i) => [stageLabel(i + 1, s.name), s.id]));
      const newLabels = new Map(def.stages.map((s, i) => [s.id, stageLabel(i + 1, s.name)]));
      let relabeled = 0, moved = 0;
      for (const p of proposals) {
        let sid = oldIds.get(String(p.Stage));
        if (!sid) continue;
        const removed = !newLabels.has(sid);
        if (removed) sid = moves[sid];
        if (!sid || !newLabels.has(sid)) throw new Error(`Work items are still in "${p.Stage}": choose a stage to move them to.`);
        if (newLabels.get(sid) === p.Stage) continue;
        addLog(p.ID, { actor, action: "stage_renamed", note: removed ? "Moved: its stage was removed in workflow update" : "Stage renamed in workflow update",
          changes: { Stage: { from: p.Stage, to: newLabels.get(sid)! } } });
        p.Stage = newLabels.get(sid)!;
        if (removed) moved++; else relabeled++;
      }
      wf = { ...structuredClone(def), version: wf.version + 1, updatedBy: actor, updatedAt: new Date().toISOString() };
      history.unshift({ version: wf.version, actor, at: wf.updatedAt!, note: note || "Saved on the Workflow page" });
      changed({ scope: "everything" });
      return { version: wf.version, relabeled, moved };
    },
    async stageCounts() {
      const counts: Record<string, number> = {};
      proposals.forEach((p) => { counts[String(p.Stage)] = (counts[String(p.Stage)] ?? 0) + 1; });
      return counts;
    },
    async workflowHistory() { return structuredClone(history); },
    async setAccess(next) { access = structuredClone(next); changed({ scope: "settings" }); },
    async setLists(next) { lists = structuredClone(next); changed({ scope: "settings" }); },
    async sfaRanks(sfa) {
      const mine = proposals.filter((p) => p.Status === "Active" && asList(p.SFA).includes(sfa));
      return { active: mine.length, ranked: mine.filter((p) => sfaValue(p["SFA Priority"], sfa) !== null)
        .map((p) => ({ id: p.ID, rank: sfaValue(p["SFA Priority"], sfa)! })).sort((a, b) => a.rank - b.rank) };
    },
    async setRank(id, sfa, rank, actor) {
      const p = proposals.find((x) => x.ID === id)!;
      const { ranked } = await this.sfaRanks(sfa);
      const others = ranked.filter((r) => r.id !== id);
      if (rank !== null && (rank < 1 || rank > others.length + 1)) throw new Error(`Pick a rank from 1 to ${others.length + 1} in ${sfa}.`);
      // close its old place, open the new one, keep 1..n
      const order = others.map((r) => r.id);
      if (rank !== null) order.splice(rank - 1, 0, id);
      let moved = 0;
      proposals = proposals.map((x) => {
        const at = order.indexOf(x.ID);
        const want = at < 0 ? null : at + 1;
        const had = sfaValue(x["SFA Priority"], sfa);
        if (!asList(x.SFA).includes(sfa) || x.Status !== "Active" || had === want) return x;
        if (x.ID !== id) moved++;
        const pri = { ...(isPerSfa(x["SFA Priority"]) ? x["SFA Priority"] : {}) };
        if (want === null) delete pri[sfa]; else pri[sfa] = want;
        return { ...x, "SFA Priority": Object.keys(pri).length ? pri : null };
      });
      addLog(id, { actor, action: "ranked", note: rank === null ? `Taken out of the ${sfa} ranking` : `Ranked #${rank} in ${sfa}`,
        changes: { "SFA Priority": { from: p["SFA Priority"] ?? null, to: proposals.find((x) => x.ID === id)!["SFA Priority"] ?? null } } });
      changed({ scope: "proposals" });
      return moved;
    },
    async files() { return []; },
    async addFile() { throw new Error("Files need the database (Supabase): they're stored on the server."); },
    async addLink() { throw new Error("Files and links need the database (Supabase)."); },
    async removeFile() { /* nothing stored here */ },
    async fileUrl() { throw new Error("Files need the database (Supabase)."); },
    async prefs(person) { return structuredClone(prefs.get(person) ?? {}); },
    async setPref(person, key, value) {
      const mine = { ...(prefs.get(person) ?? {}) };
      if (value === null) delete mine[key]; else mine[key] = structuredClone(value);
      prefs.set(person, mine);
    },
    async reset() {
      proposals = withSubmitter(structuredClone(SEED));
      wf = structuredClone(DEFAULT_WORKFLOW);
      access = defaultAccess();
      lists = normalizeLists(null);
      log = [];
      touched.clear();
      changed({ scope: "everything" });
    },
  };
}

/** DEV ONLY (break-ui), and only with demo features on (VITE_DEMO_FEATURES): ?data=worst | empty | one | huge runs the
 * app in this browser on a worst-case fixture. */
export const DEV_DATA = DEMO_FEATURES && import.meta.env.DEV && typeof location !== "undefined"
  ? new URLSearchParams(location.search).get("data") : null;
const devSeed = DEMO_FEATURES && DEV_DATA ? worstCaseData(DEV_DATA, SEED) : null;
// The database when one is configured (VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY), otherwise demo mode: the same
// queries against an in-memory copy of the sample data in this browser.
const backend: Backend = devSeed ? localBackend(devSeed) : HAS_BACKEND ? supabaseBackend() : localBackend();
/** Is the app on the shared database? false = demo mode (data stays in this browser). */
export const isLive = backend.live;
export const SAMPLE_COUNT = SEED.length;

// --- Reading: one hook per kind of question -----------------------------------

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,          // the live feed keeps answers fresh; this is only a safety net
      refetchOnWindowFocus: true, // coming back to a tab after a while refreshes what's on screen
      retry: 2,
    },
  },
});

const KEY = {
  prefs: ["osdi-prefs"],   // not under "osdi": live updates and demo resets don't touch personal settings
  everything: ["osdi"],
  proposals: ["osdi", "proposals"],
  settings: ["osdi", "settings"],
  access: ["osdi", "settings", "access"],
  lists: ["osdi", "settings", "lists"],
};

export function useAccess() {
  return useQuery({ queryKey: KEY.access, queryFn: () => backend.access() });
}

export function useLists() {
  return useQuery({ queryKey: KEY.lists, queryFn: () => backend.lists() });
}

export function useStats(vis: Visibility | undefined) {
  return useQuery({
    queryKey: [...KEY.proposals, "stats", vis],
    queryFn: () => backend.stats(vis!),
    enabled: !!vis,
    placeholderData: keepPreviousData,
  });
}

export function useProposal(id: number) {
  return useQuery({ queryKey: [...KEY.proposals, "one", id], queryFn: () => backend.get(id) });
}

/** A proposal's Activity Log, newest first. Refreshes with the proposal whenever anything changes. */
export function useActivity(id: number) {
  return useQuery({ queryKey: [...KEY.proposals, "activity", id], queryFn: () => backend.activity(id) });
}

const pageKey = (q: PageQuery) => [...KEY.proposals, "page", q];

/** One page of a table. The next page is fetched in the background, so "Next" is instant. */
export function useProposalPage(q: PageQuery | undefined) {
  const result = useQuery({
    queryKey: q ? pageKey(q) : [...KEY.proposals, "page", "waiting"],
    queryFn: () => backend.page(q!),
    enabled: !!q,
    placeholderData: keepPreviousData,
  });
  const total = result.data?.total ?? 0;
  const signature = JSON.stringify(q);
  useEffect(() => {
    if (!q || result.isPlaceholderData || (q.page + 1) * q.pageSize >= total) return;
    const next = { ...q, page: q.page + 1 };
    queryClient.prefetchQuery({ queryKey: pageKey(next), queryFn: () => backend.page(next) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, total, result.isPlaceholderData]);
  return result;
}

export function useVisibleCount(vis: Visibility | undefined) {
  return useQuery({ queryKey: [...KEY.proposals, "count", vis], queryFn: () => backend.count(vis!), enabled: !!vis });
}

export function useIntakeCount(enabled = true) {
  return useQuery({ queryKey: [...KEY.proposals, "intake-count"], queryFn: () => backend.intakeCount(), enabled });
}

export function useLatest(n: number) {
  return useQuery({ queryKey: [...KEY.proposals, "latest", n], queryFn: () => backend.latest(n) });
}

/** Keep this screen live. `onArrival` hears about each new proposal (not the sample ones a reset puts back). */
export function useLiveUpdates(onArrival?: (p: Proposal) => void) {
  const arrival = useRef(onArrival);
  arrival.current = onArrival;
  useEffect(() => {
    const pending = new Set<Change["scope"]>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = () => {
      timer = undefined;
      for (const scope of pending) queryClient.invalidateQueries({ queryKey: KEY[scope] }); // refetches only what's on screen
      if (pending.has("everything")) queryClient.invalidateQueries({ queryKey: KEY.prefs });   // back after a dropped connection
      pending.clear();
    };
    const unsubscribe = backend.subscribe((change) => {
      if (change.inserted && change.inserted.ID > SEED.length) arrival.current?.(change.inserted);
      pending.add(change.scope);
      timer ??= setTimeout(flush, 300); // a burst of changes becomes one refresh every 0.3 s
    });
    return () => { clearTimeout(timer); unsubscribe(); };
  }, []);
}

// --- Writing ------------------------------------------------------------------

/** Build a new proposal from the intake form. It waits in Intake until the core team reviews it. `person` submitted it
 * (Submitted By: the signed-in person, or the public form's typed name); `pi` is its Principal Investigator if someone
 * else (staff may name another PI; edit rights while Pending still follow Submitted By). */
export function newProposalRecord(person: string, values: Record<string, Value>, sfaGuess: string,
  extra: Record<string, Value> = {}, pi: string = person): Record<string, Value> {
  const record: Record<string, Value> = Object.fromEntries(FIELDS.map((f) => [f.name, f.type === "multi" ? [] : null]));
  Object.assign(record, values, extra);
  const today = todayIso();
  Object.assign(record, {
    SFA: [],
    "Suggested SFA": sfaGuess,
    Status: PENDING_INTAKE,
    Stage: stages()[0].label,
    "Intake Decision": "Pending",
    "Authorization Path": AUTHORIZATION_PATHS[0],
    "Last Gate Decision": GATE_DECISIONS[0],
    "Principal Investigator": pi,
    "Submitted By": person,
    "Date Entered": today,
    "Last Updated": today,
  });
  checkRequired(record);
  return record;
}

/** `extra` carries things the proposer doesn't edit later, like the public form's Submitter Email. */
export async function submitProposal(person: string, values: Record<string, Value>, sfaGuess: string,
  extra: Record<string, Value> = {}, pi: string = person): Promise<Proposal> {
  const record = newProposalRecord(person, values, sfaGuess, extra, pi);
  const id = await backend.insert(record);
  queryClient.invalidateQueries({ queryKey: KEY.proposals });
  return { ...record, ID: id };
}

/** Save edits to some fields of one proposal. Only changed fields are sent, and the database logs them
 * under `actor` (the demo's person switcher). Returns the names of the fields that changed. */
export async function saveProposal(proposal: Proposal, values: Record<string, Value>, actor: string): Promise<string[]> {
  const changed = Object.keys(values).filter((k) => !sameValue(proposal[k], values[k]));
  checkRequired({ ...proposal, ...values });
  if (changed.length) {
    const changes = Object.fromEntries(changed.map((k) => [k, values[k]]));
    await backend.update(proposal.ID, { ...changes, "Last Updated": todayIso() }, actor);
    await queryClient.invalidateQueries({ queryKey: KEY.proposals });
  }
  return changed;
}

/** The core team's intake review, done by the database in one step (it refuses if someone already decided):
 * accept into one or more SFAs, or deny straight to the Archive. */
export async function decideIntake(proposal: Proposal, actor: string, d: IntakeDecision) {
  if (d.accept && !d.sfas.length) throw new Error("Pick at least one SFA.");
  if (!d.accept && !d.reason.trim()) throw new Error("Please give an Archive Reason (it's shown with the work item).");
  const decision = d.accept ? { ...d, sfas: SFAS.filter((s) => d.sfas.includes(s)) } : d;
  // Fill in whether it usually goes to PIPR, from its work type, unless someone already said
  const extra: Record<string, Value> = d.accept && !proposal["Goes to PIPR"]
    ? { "Goes to PIPR": PIPR_DEFAULTS[String(proposal["Work Type"])] ?? null } : {};
  await backend.decideIntake(proposal.ID, actor, decision, extra);
  await queryClient.invalidateQueries({ queryKey: KEY.proposals });
}

/** Send an archived proposal back to Intake for another review. */
export async function returnToIntake(proposal: Proposal, actor: string, note: string) {
  await backend.returnToIntake(proposal.ID, actor, note);
  await queryClient.invalidateQueries({ queryKey: KEY.proposals });
}

/** Move to the next stage that applies (the database checks it's the next one). At a gate, pass the decision. */
export async function advanceStage(proposal: Proposal, actor: string, a: Advance) {
  await backend.advanceStage(proposal.ID, actor, a);
  await queryClient.invalidateQueries({ queryKey: KEY.proposals });
}

/** Send back to an earlier stage (core team, or a manager of one of its SFAs), with a reason. */
export async function sendBackStage(proposal: Proposal, actor: string, stage: number, reason: string) {
  await backend.sendBack(proposal.ID, actor, stage, reason);
  await queryClient.invalidateQueries({ queryKey: KEY.proposals });
}

/** The files and links this person sees on a proposal (proposers: theirs plus the shared ones). */
export function useFiles(id: number, actor: string) {
  return useQuery({ queryKey: [...KEY.proposals, "files", id, actor], queryFn: () => backend.files(id, actor) });
}
async function afterFiles(id: number) {
  await queryClient.invalidateQueries({ queryKey: [...KEY.proposals, "files", id] });
  await queryClient.invalidateQueries({ queryKey: [...KEY.proposals, "activity", id] });
}
export async function addFile(id: number, actor: string, file: Blob, name: string, mime: string, shared: boolean) {
  try { await backend.addFile(id, actor, file, name, mime, shared); } finally { await afterFiles(id); }
}
export async function addLink(id: number, actor: string, title: string, url: string, shared: boolean) {
  await backend.addLink(id, actor, title, url, shared);
  await afterFiles(id);
}
export async function removeFile(id: number, fileId: number, actor: string) {
  await backend.removeFile(fileId, actor);
  await afterFiles(id);
}
export const fileUrl = (path: string) => backend.fileUrl(path);

/** One SFA's ranking (for "Ranked #2 of 15 in HITS" and the "this moves N proposals" warning). */
export function useSfaRanks(sfa: string, enabled = true) {
  return useQuery({ queryKey: [...KEY.proposals, "ranks", sfa], queryFn: () => backend.sfaRanks(sfa), enabled });
}

/** Rank a proposal within one SFA (null = take it out). The database moves the others and logs every move. */
export async function setSfaRank(proposal: Proposal, sfa: string, rank: number | null, actor: string): Promise<number> {
  const moved = await backend.setRank(proposal.ID, sfa, rank, actor);
  await queryClient.invalidateQueries({ queryKey: KEY.proposals });
  return moved;
}

/** Reopen a finished proposal (core team), with a reason. */
export async function reopenProposal(proposal: Proposal, actor: string, reason: string) {
  await backend.reopen(proposal.ID, actor, reason);
  await queryClient.invalidateQueries({ queryKey: KEY.proposals });
}

/** What needs this person now (My queue). Refreshes with every change, like the rest. */
export function useQueue(q: QueueQuery | null) {
  return useQuery({ queryKey: [...KEY.proposals, "queue", q], queryFn: () => backend.queue(q!), enabled: !!q });
}

/** Keep the database's field rules the same as config.ts, and store OSDI's default stages the first time. */
export function useWorkflowSync() {
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (await backend.workflowVersion() !== workflowMeta().version && !cancelled) {
          await backend.syncWorkflow();
          queryClient.invalidateQueries({ queryKey: KEY.proposals });
        }
        if (!cancelled && !(await backend.workflowDef())) {
          await backend.initWorkflow(DEFAULT_WORKFLOW);
          queryClient.invalidateQueries({ queryKey: KEY.everything });
        }
      } catch { /* tried again on the next visit */ }
    })();
    return () => { cancelled = true; };
  }, []);
}

/** OSDI's stages, from the database (the same for everyone; live). The app switches to them as they arrive. */
export function useWorkflowDef() {
  const result = useQuery({ queryKey: [...KEY.settings, "workflow"], queryFn: () => backend.workflowDef() });
  if (result.data) setWorkflow(result.data);
  return result;
}

export function useStageCounts(enabled: boolean) {
  return useQuery({ queryKey: [...KEY.proposals, "stage-counts"], queryFn: () => backend.stageCounts(), enabled });
}

export function useWorkflowHistory() {
  return useQuery({ queryKey: [...KEY.settings, "workflow-history"], queryFn: () => backend.workflowHistory() });
}

/** Save a new version of OSDI's stages (Core Team). `moves`: removed stage id -> stage id for the proposals in it. */
export async function saveWorkflow(def: WorkflowDef, actor: string, moves: Record<string, string>, note: string) {
  const saved = await backend.saveWorkflow(def, actor, moves, note);
  await queryClient.invalidateQueries({ queryKey: KEY.everything });
  return saved;
}
export { workflowDef as currentWorkflowDef };

/** Change one person's SFAs. The screen updates at once; the database catches up. */
export async function saveAccess(access: Access, person: string, sfas: string[]) {
  if (!sfas.length) throw new FormError(`${person} needs at least one SFA. Add another SFA before removing this one.`);
  const next = { ...access, [person]: sfas };
  queryClient.setQueryData(KEY.access, next);
  try {
    await backend.setAccess(next);
  } finally {
    queryClient.invalidateQueries({ queryKey: KEY.access });
  }
}

/** Change one dropdown list: its active options and its deactivated ones (kept on old records, hidden from pickers). */
export async function saveList(lists: ListsState, name: ListName, active: string[], inactive: string[]) {
  if ([...active, ...inactive].some((o) => o.trim().toLowerCase() === NOT_SET.toLowerCase())) throw new Error(NOT_SET_REFUSED);
  const next: ListsState = { active: { ...lists.active, [name]: active }, inactive: { ...lists.inactive, [name]: inactive } };
  queryClient.setQueryData(KEY.lists, next);
  try {
    await backend.setLists(next);
  } finally {
    queryClient.invalidateQueries({ queryKey: KEY.lists });
  }
}

// --- Personal settings ----------------------------------------------------------
// GLOBAL RULE: every personal setting follows the person across computers and browsers. Column order, visible
// columns, widths, sort, filters, search, the "All SFAs" and "My work types" switches, dismissed tips, and any
// future preference live in the database's user_prefs table, keyed by person. localStorage is only a fast cache for
// the first paint; the database's copy replaces it as soon as it loads.
// The key is the demo's person name. Once sign-in exists it becomes the Supabase Auth user id (auth.uid()).

export type Prefs = Record<string, unknown>;
const PREF_SAVE_DELAY = 300; // ms: a burst of changes (typing in the search box, dragging) is one save
const prefsKey = (person: string) => [...KEY.prefs, person];
const cacheKey = (person: string) => `osdi.prefs.${person}`;
/** Changes not yet confirmed by the database, by `person\nkey`: they win over what a fetch brings back. */
const unsaved = new Map<string, { value: unknown; timer?: ReturnType<typeof setTimeout> }>();

function readCache(person: string): Prefs | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(cacheKey(person)) ?? "null");
    return v && typeof v === "object" && !Array.isArray(v) ? v : undefined;
  } catch { return undefined; }
}
/** One setting from this browser's cached copy: for the first paint, before the database answers. */
export function cachedPref(person: string, key: string): unknown {
  return readCache(person)?.[key];
}
function writeCache(person: string, prefs: Prefs) {
  try { localStorage.setItem(cacheKey(person), JSON.stringify(prefs)); } catch { /* no storage: the database still has it */ }
}

/** Settings earlier versions kept only in this browser, moved into the database on first load. */
function legacyPrefs(person: string): [string, string, (raw: string) => unknown][] {
  return [
    [`osdi.columns.tracker.${person}`, "columns.tracker", (raw) => JSON.parse(raw)],
    [`osdi.myWorkTypes.${person}`, "switch.myWorkTypes", (raw) => raw !== "off"],
    [`osdi.allSfas.${person}`, "switch.allSfas", (raw) => raw === "on"],
  ];
}

/** Portfolio's one table replaces the Tracker's and the Archive's settings: their columns, widths, sort and
 * filters merge into `*.portfolio`, once (the marker `migrated.portfolio`). A new key is written only when an old one
 * existed; the old keys stay, for rollback (and since the redesign the Archive page reads and writes its `*.archive`
 * keys again; a Status copied into Portfolio's filters stays saved, unapplied). Without the marker, Columns → Reset (which deletes columns.portfolio)
 * would bring the old tracker columns back. */
export const PORTFOLIO_MIGRATED = "migrated.portfolio";
export function portfolioMigration(stored: Prefs): Record<string, unknown> {
  const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null);
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((c): c is string => typeof c === "string") : null);
  const out: Record<string, unknown> = {};
  const [ct, ca] = [list(stored["columns.tracker"]), list(stored["columns.archive"])];
  if (ct || ca) {
    const cols = [...(ct ?? TRACKER_COLUMNS)];
    const after = (col: string, anchor: string) => {
      if (cols.includes(col)) return;
      const at = cols.indexOf(anchor);
      cols.splice(at < 0 ? cols.length : at + 1, 0, col);
    };
    after("SFA Priority", cols.includes("Stage") ? "Stage" : "Title");
    after("Status", "SFA Priority");
    after("Archive Reason", "Status");
    for (const c of ca ?? []) if (!cols.includes(c) && c !== "Last Updated") cols.push(c);
    if (!cols.includes("Last Updated")) cols.push("Last Updated");
    out["columns.portfolio"] = cols;
  }
  const [wt, wa] = [obj(stored["widths.tracker"]), obj(stored["widths.archive"])];
  if (wt || wa) out["widths.portfolio"] = { ...wa, ...wt };
  const sort = stored["sort.tracker"] ?? stored["sort.archive"];
  if (sort) out["sort.portfolio"] = sort;
  const [ft, fa] = [obj(stored["filters.tracker"]), obj(stored["filters.archive"])];
  if (ft || fa) {
    const picked: Record<string, unknown> = { ...(obj(ft?.picked) ?? {}) };
    for (const [k, vs] of Object.entries(obj(fa?.picked) ?? {})) {
      if (!(Array.isArray(picked[k]) && (picked[k] as unknown[]).length)) picked[k] = vs;
    }
    const search = typeof ft?.search === "string" && ft.search.trim() ? ft.search : typeof fa?.search === "string" ? fa.search : "";
    out["filters.portfolio"] = { picked, search };
  }
  return out;
}

async function loadPrefs(person: string): Promise<Prefs> {
  const stored = await backend.prefs(person);
  for (const [oldKey, key, parse] of legacyPrefs(person)) {
    let raw: string | null = null;
    try { raw = localStorage.getItem(oldKey); } catch { break; }
    if (raw === null) continue;
    if (!(key in stored)) {
      try {
        stored[key] = parse(raw);
        await backend.setPref(person, key, stored[key]);
      } catch { /* unreadable old value: skip it */ }
    }
    try { localStorage.removeItem(oldKey); } catch { /* ignore */ }
  }
  if (!(PORTFOLIO_MIGRATED in stored)) {
    try {
      const moved = portfolioMigration(stored);
      for (const [key, value] of Object.entries(moved)) {
        if (key in stored) continue;
        stored[key] = value;
        await backend.setPref(person, key, value);
      }
      stored[PORTFOLIO_MIGRATED] = true;
      await backend.setPref(person, PORTFOLIO_MIGRATED, true);
    } catch { /* tried again on the next load */ }
  }
  for (const [id, change] of unsaved) {
    const [who, key] = id.split("\n");
    if (who !== person) continue;
    if (change.value === null) delete stored[key]; else stored[key] = change.value;
  }
  writeCache(person, stored);
  return stored;
}

/** This person's settings: the cached copy at once, then the database's. */
export function usePrefs(person: string) {
  return useQuery({ queryKey: prefsKey(person), queryFn: () => loadPrefs(person), placeholderData: () => readCache(person) });
}

/** Change one setting: the screen updates at once, the database a moment later. null = back to the default. */
export function setPref(person: string, key: string, value: unknown) {
  queryClient.setQueryData<Prefs>(prefsKey(person), (old) => {
    const next = { ...(old ?? readCache(person) ?? {}) };
    if (value === null || value === undefined) delete next[key]; else next[key] = value;
    writeCache(person, next);
    return next;
  });
  const id = `${person}\n${key}`;
  clearTimeout(unsaved.get(id)?.timer);
  const entry: { value: unknown; timer?: ReturnType<typeof setTimeout> } = { value: value ?? null };
  entry.timer = setTimeout(() => {
    entry.timer = undefined;
    backend.setPref(person, key, entry.value)
      .catch(() => { /* kept on screen and in the cache; the next change saves it again */ })
      // keep overriding fetches for a moment, in case one started before this save landed
      .finally(() => setTimeout(() => { if (unsaved.get(id) === entry) unsaved.delete(id); }, 3000));
  }, PREF_SAVE_DELAY);
  unsaved.set(id, entry);
}

/** One setting and its setter. Falls back to `fallback` until it's been set (or after "reset to default"). */
export function usePref<T>(person: string, key: string, fallback: T): [T, (value: T | null) => void] {
  const prefs = usePrefs(person).data;
  const value = prefs && key in prefs ? (prefs[key] as T) : fallback;
  return [value, (next) => setPref(person, key, next)];
}

/** Have this person's settings arrived (from the cache or the database)? Tables wait for them. */
export function usePrefsReady(person: string): boolean {
  return usePrefs(person).data !== undefined;
}

// Leaving the page: send any settings still waiting for their save
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => {
    for (const [id, change] of unsaved) {
      if (!change.timer) continue;
      clearTimeout(change.timer);
      const [person, key] = id.split("\n");
      backend.setPref(person, key, change.value).catch(() => {});
    }
  });
}

export async function resetDemo() {
  await backend.reset();
  await queryClient.invalidateQueries({ queryKey: KEY.everything });
}

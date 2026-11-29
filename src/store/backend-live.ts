// THE LIVE BACKEND: Supabase (PostgreSQL). Reads are plain queries on the proposals table and its views; every change
// goes through a database function in supabase/schema.sql, which checks who is asking and writes the Activity Log.
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "../supabase-config";
import { DEFAULT_WORKFLOW, SFAS, WorkflowDef } from "../config";
import { Access, Proposal, Value, Visibility, defaultAccess, normalizeLists } from "../logic";
import { nextStepLabel, workflowMeta } from "../workflow-rules";
import {
  Activity, Backend, FILES_BUCKET, FILTER_COLUMNS, LIST_FILTER_COLUMNS, NEEDS_WORK, NEXT_STEP_FILTER, NOT_RANKED,
  NOT_SET, NOT_SET_FIELDS, OVER_BUDGET_FILTER, PRIORITY_FILTER, ProposalFile, RANKED, READY, SEED, SEED_FILES,
  SORT_COLUMNS, STAGE_ENTERED, Stats, WorkflowSaved, WorkflowVersion, coreGateStages, daysAgo, notCoreGate,
  nothingVisible, priorityColumn, quoted, withoutId,
} from "./types";

// --- Supabase -----------------------------------------------------------------

export function supabaseBackend(): Backend {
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

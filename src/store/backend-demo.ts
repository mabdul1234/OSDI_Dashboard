// THE DEMO BACKEND: used when no database is configured. The same questions as the live backend, answered from an
// in-browser copy of the sample data (src/seed.json), with the same rules the database enforces.
import {
  DEFAULT_WORKFLOW, GATE_CORE_ONLY, INTAKE_ACCEPTED, INTAKE_DENIED, INTAKE_PENDING, NOT_SELECTED, OTHER_OUTCOME,
  PENDING_INTAKE, SFAS, WorkflowDef, stageLabel,
} from "../config";
import {
  FormError, Proposal, Value, Visibility, asList, checkValues, defaultAccess, isArchived, isCoreTeam, isFinished,
  isOverBudget, isPending, matchesSearch, matchesVisibility, normalizeLists, sameValue, strategicScore, todayIso,
  workingOrRequested, isPerSfa, sfaValue, submitterOf,
} from "../logic";
import {
  canSendBack, earlierGaps, firstWorkStage, lastStageNo, nextStage, nextStepOf, stageName, stages, workflowMeta,
  workflowOf,
} from "../workflow-rules";
import { Prefs } from "./prefs";
import {
  Activity, Backend, Change, NEEDS_WORK, NEXT_STEP_FILTER, NOT_RANKED, NOT_SET, NOT_SET_FIELDS, OVER_BUDGET_FILTER,
  PRIORITY_FILTER, Phase, RANKED, READY, SEED, STAGE_ENTERED, WorkflowVersion, coreGateStages, daysAgo, notCoreGate,
} from "./types";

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

export function localBackend(seed: Proposal[] = SEED): Backend {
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

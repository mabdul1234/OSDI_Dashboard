// TASKS: what needs the signed-in person now, one table per kind of task, longest waiting first.
// Core Team: Intake Decisions and Gate Decisions. SFA managers: Decision Needed, Ready to Advance, Has Missing Info.
import { ReactNode, useState } from "react";
import { WORK_TYPES } from "../config";
import { FilterBar, ProposalTable, useListOptions } from "../components";
import {
  Access, Proposal, SEE_ALL, Value, asList, isCoreTeam, calendarDaysSince, isPending, isProposer, waitedFor, dashed,
} from "../logic";
import { earlierGaps, nextStage, nextStepOf, stageNumber, viewerSfas, workflowOf } from "../workflow-rules";
import { QueueItems, QueueQuery, STAGE_ENTERED, Sort, useAccess, useQueue } from "../store";
import { LoadError, PageProps } from "./shared";
import { TABLES, TableBlock, TableColumns, useTable } from "./table";

// --- Tasks: what needs this person now -------------------------------------------

/** What My queue asks the database for, for this person (proposers have no queue). */
export function queueQueryFor(person: string, access: Access | undefined): QueueQuery | null {
  if (isProposer(person)) return null;
  if (isCoreTeam(person)) return { kind: "core" };
  const sfas = viewerSfas(person, access);
  return sfas ? { kind: "manager", sfas } : null;
}

export function queueCount(items: QueueItems | undefined): number {
  return items ? items.intake.length + items.osdiPriority.length + items.mine.length : 0;
}

interface QueueRow { proposal: Proposal; need: string }
/** What a group's rows wait at: intake (since submitted), a gate, or a stage's work (since it reached the stage). */
type WaitKind = "intake" | "gate" | "stage";
interface QueueSection { key: string; title: string; empty: string; wait: WaitKind; rows: QueueRow[] }

/** When a row reached the step it waits at: a submission's Date Entered; otherwise when it reached its
 * current stage (the database's stage_entered_at, which moves only when the stage changes), with Last Updated as the
 * fallback for a row that has none. */
function waitingSince(p: Proposal): string | null {
  const since = isPending(p) ? p["Date Entered"] ?? p[STAGE_ENTERED] : p[STAGE_ENTERED] ?? p["Last Updated"];
  return since ? String(since) : null;
}

/** How long a row has waited at its step: "7 months", or "Today". */
function waitText(p: Proposal): string {
  const since = waitingSince(p);
  if (!since) return "—";
  return waitedFor(calendarDaysSince(since)) || "Today";
}

/** Each task table's columns: intake rows have no SFA or stage yet, so they show the proposer's suggestion instead */
const TASK_COLUMNS: Record<WaitKind, string[]> = {
  intake: ["ID", "Title", "Suggested SFA", "Work Type", "Principal Investigator", "Action Needed", "Time Waiting"],
  gate: ["ID", "Title", "SFA", "Work Type", "Stage", "Action Needed", "Time Waiting"],
  stage: ["ID", "Title", "SFA", "Work Type", "Stage", "Action Needed", "Time Waiting"],
};

/** One group of Tasks as a table, like the Work Tracker: a heading with its count, then one row per work item.
 * Clicking a row opens the work item at its current stage. Sorting happens here (the rows are already loaded). */
function TaskTable({ title, rows, empty, wait }: { title: string; rows: QueueRow[]; empty?: string; wait: WaitKind }) {
  const [sort, setSort] = useState<Sort | null>(null);
  if (!rows.length && !empty) return null;
  const data: Proposal[] = rows.map(({ proposal: p, need }) => ({ ...p, "Action Needed": need, "Time Waiting": waitText(p) }));
  const key = (p: Proposal, col: string) => (col === "ID" ? p.ID : asList(p[col] as Value).join(", ").toLowerCase());
  const sorted = sort
    ? [...data].sort((a, b) => { const x = key(a, sort.col), y = key(b, sort.col); return (x < y ? -1 : x > y ? 1 : 0) * sort.dir; })
    : data;
  return (
    <section className="task-group">
      <h2 className="task-title">{title}<span className="badge usa-tag plain"><span className="sr-only">, </span>{rows.length}<span className="sr-only"> waiting</span></span></h2>
      {!rows.length ? <p className="caption task-empty">{empty}</p>
        : <ProposalTable rows={sorted} columns={TASK_COLUMNS[wait]} sort={sort} onSort={setSort} cardMain={["Title", "Action Needed", "Time Waiting"]} />}
    </section>
  );
}

/** Longest waiting first (display only): by the same date the row shows ("waiting 3 days"), so
 * the order always matches the words; whole days first, then the exact moment, then ID. Rows with no date go last. */
function oldestFirst(rows: QueueRow[]): QueueRow[] {
  const days = (r: QueueRow) => { const s = waitingSince(r.proposal); return s ? calendarDaysSince(s) : -1; };
  const when = (r: QueueRow) => Date.parse(waitingSince(r.proposal) ?? "") || 0;
  return [...rows].sort((a, b) => days(b) - days(a) || when(a) - when(b) || a.proposal.ID - b.proposal.ID);
}

/** Tasks (was My queue / Needs you): what needs this person now, longest waiting first, one table per kind of task.
 * The Core Team's first table is Intake Decisions. */
export function QueuePage({ person }: PageProps) {
  const access = useAccess();
  const q = queueQueryFor(person, access.data);
  const queue = useQueue(q);
  const viewer = viewerSfas(person, access.data);
  const header = <h1>Tasks</h1>;
  if (!q) return <>{header}<p className="caption">No tasks.</p></>;
  if (!queue.data) return <>{header}<LoadError error={queue.error ?? access.error} />{!queue.error && <p className="caption">Loading…</p>}</>;
  const { intake, osdiPriority, mine } = queue.data;
  const show = (sections: QueueSection[]) => (
    <>
      {header}
      {sections.every((g) => !g.rows.length)
        ? <p className="queue-empty">No tasks right now. <a href="#/portfolio">Open the Work Tracker</a></p>
        : sections.map((g) => <TaskTable key={g.key} title={g.title} rows={g.rows} empty={g.empty} wait={g.wait} />)}
    </>
  );
  if (q.kind === "core") {
    return show([
      { key: "intake", title: "Intake Decisions", empty: "Nothing is waiting for intake.", wait: "intake",
        rows: oldestFirst(intake.map((p) => ({ proposal: p, need: "Accept or deny" }))) },
      { key: "gate", title: "Gate Decisions", empty: "Nothing is waiting at a gate.", wait: "gate",
        rows: oldestFirst(osdiPriority.map((p) => ({ proposal: p,
          need: p["OSDI Priority"] == null ? "Set OSDI Priority, then decide" : "Record the gate decision" }))) },
    ]);
  }
  // An SFA manager: their SFAs' work items, by what they need
  const missingText = (p: Proposal) => {
    const stages = workflowOf(p, viewer);
    const cur = stages.find((s) => s.status === "current");
    const items = [...(cur?.missing.filter((f) => !f.coreOnly).map((f) => f.name) ?? []),   // Core-only fields aren't theirs
      ...earlierGaps(p, viewer).flatMap((g) => g.missing.map((f) => `${f.name} (stage ${g.no})`))];
    return items.length ? `Missing: ${items.join(", ")}` : "Waiting on another SFA's input";
  };
  const groups: Record<string, QueueRow[]> = { gate: [], ready: [], work: [] };
  for (const p of mine) {
    const step = nextStepOf(p, viewer);
    const next = nextStage(p, stageNumber(p.Stage));
    if (step.key === "gate") groups.gate.push({ proposal: p, need: "Record the decision" });
    else if (step.key === "ready") groups.ready.push({ proposal: p, need: next ? `Advance to ${dashed(next.name)}` : "Advance to the next stage" });
    else if (step.key === "work" || earlierGaps(p, viewer).length) groups.work.push({ proposal: p, need: missingText(p) });
  }
  return show([
    { key: "gate", title: "Decision Needed", empty: "No decisions waiting.", wait: "gate", rows: oldestFirst(groups.gate) },
    { key: "ready", title: "Ready to Advance", empty: "Nothing ready to advance.", wait: "stage", rows: oldestFirst(groups.ready) },
    { key: "work", title: "Has Missing Info", empty: "Nothing is missing information.", wait: "stage", rows: oldestFirst(groups.work) },
  ]);
}

// --- Intake (core team) -------------------------------------------------------

export function IntakePage({ person, title = "Intake", back }: PageProps & { title?: string; back?: ReactNode }) {
  const lists = useListOptions();
  const table = useTable(person, TABLES.intake, SEE_ALL, "intake");
  return (
    <>
      {back}
      <h1>{title}</h1>
      <FilterBar filters={[["Work Type", WORK_TYPES], ["Sponsor Area / Target", lists["Sponsor Areas"]]]}
        state={table.filters} setState={table.setFilters} extra={<TableColumns table={table} />} />
      <LoadError error={table.error} />
      <TableBlock table={table} empty="Nothing is waiting for intake." />
    </>
  );
}

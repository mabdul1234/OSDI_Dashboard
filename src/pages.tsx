// PAGES - one component per page. Each asks the database only for what it shows.
// (A single proposal's page is in proposal-page.tsx.)
import { ReactNode, useEffect, useId, useRef, useState } from "react";
import {
  AO_OR_DIRECTED, ARCHIVE_COLUMNS, CLOSED_ONLY_COLUMNS, CLOSED_STATUSES, DEFAULT_LISTS, INTAKE_COLUMNS, ListName, MY_COLUMNS,
  NOT_SURE, PEOPLE, PORTFOLIO_COLUMNS, PROPOSERS_SEE_EVALUATION, PUSH_PULL, SFAS, STATUSES, STATUS_TONES, TONES,
  WORK_TYPES,
} from "./config";
import {
  Bubble, ColumnPicker, proposalHref, FilterBar, FormValues, Icon, IntakeFields, Message, Pager, Pills, ProposalTable, emptyFilters,
  ALL_COLUMNS, FilterState, InvalidContext, initialValues, knownColumns, useDebounced, useListOptions,
} from "./components";
import { SfaStatusChart, StageChart, StatusDonut } from "./charts";
import { Attachment, AttachmentsStep, uploadAttachments } from "./files";
import { Expand, FlipList } from "./motion";
import {
  Access, FormError, Proposal, SEE_ALL, Value, Visibility, asList, cleanValue, fieldDef, fieldsIn, focusWorkTypes, isCoreTeam,
  isPerSfa,
  calendarDaysSince, canViewAllSfas, isPending, isProposer, sfaValue, visibilityFor, waitedFor, dashed,
} from "./logic";
import { earlierGaps, nextStage, nextStepOf, stageLabels, stageNumber, viewerSfas, workflowOf } from "./workflow-rules";
import {
  NEEDS_WORK, NEXT_STEP_FILTER, NOT_RANKED, NOT_SET, NOT_SET_REFUSED, OVER_BUDGET, OVER_BUDGET_FILTER, PRIORITY_FILTER, PRIORITY_OPTIONS, PageQuery, Phase,
  QueueItems, QueueQuery, READY, STAGE_ENTERED, Sort, saveAccess, saveList, submitProposal, useAccess, useQueue,
  useIntakeCount, useLists, usePref, usePrefsReady, useProposalPage, useStats, useVisibleCount,
} from "./store";

/** A short note in the toast stack: "ok" for a completed save, "warn" for a save with a problem, "error" for one that
 * failed (errors stay until closed). */
export type FlashKind = "ok" | "warn" | "error";
/** A note with an Undo button (instead of asking first): `undo` puts things back; `commit` does the deferred work (a
 * file's removal) when the note goes without Undo: it times out, is closed, or the person changes. Each runs at most
 * once, and never both. `focus`: move focus to the Undo button (the control that was pressed has gone). */
export interface UndoNote { undo: () => void; commit?: () => void; focus?: boolean; label?: string }   // label: the button's text (Undo)
export type Flash = (message: string, kind?: FlashKind, undo?: UndoNote) => void;
export interface PageProps { person: string; flash: Flash }

const PAGE_SIZE = 50;

export function errorText(e: unknown): string {
  return e instanceof FormError ? e.message : "Something went wrong saving: " + (e instanceof Error ? e.message : String(e));
}

export function LoadError({ error }: { error: Error | null }) {
  return error ? <Message kind="error">Can't reach the database: {error.message}</Message> : null;
}

export const SUBMITTED_MESSAGE = "Submitted — OSDI Core Team will review it in Intake.";

/** Turn the intake form's values into what we store. */
export function cleanedProposal(values: FormValues): Record<string, Value> {
  return Object.fromEntries(fieldsIn("proposal", undefined, values).map((f) => [f.name, cleanValue(f, values[f.name] ?? "")]));
}

// --- Dashboard ----------------------------------------------------------------

export function Dashboard({ person, title = "Dashboard Overview" }: PageProps & { title?: string }) {
  const access = useAccess();
  const stats = useStats(visibilityFor(person, access.data));
  const intake = useIntakeCount(isCoreTeam(person));
  if (!stats.data) return <><h1>{title}</h1><LoadError error={stats.error ?? access.error} />{!stats.error && <p className="caption">Loading…</p>}</>;
  const { byStatus, bySfaStatus, activeByStage, activeBudget } = stats.data;
  const counts = Object.fromEntries(STATUSES.map((s) => [s, byStatus[s] ?? 0]));
  const total = STATUSES.reduce((t, s) => t + counts[s], 0);
  return (
    <>
      <h1>{title}</h1>
      <LoadError error={stats.error} />
      {/* Only the core team can open Intake, so only they get the banner (the count may be cached from another role) */}
      {isCoreTeam(person) && !!intake.data && (
        <Message kind="warn" className="intake-alert">
          <span className="intake-alert-row">
            <b>{intake.data} {intake.data === 1 ? "item" : "items"} to be reviewed</b>
            <a className="btn usa-button usa-button--outline review-btn" href="#/tasks">Review Them</a>
          </span>
        </Message>
      )}
      <section className="card">
        <h2 className="card-title">Status Summary</h2>
        <div className="status-summary">
          <div className="donut-cell">{total > 0 && <StatusDonut counts={counts} total={total} />}</div>
          <div className="status-tiles">
            {STATUSES.map((s) => (
              <div key={s} className="status-tile">
                <div className="t"><i style={{ background: TONES[STATUS_TONES[s]].solid }} aria-hidden="true" />{s}</div>
                <div className="n">{counts[s].toLocaleString()}</div>
              </div>
            ))}
            <div className="status-tile budget">
              <div className="t"><i className="budget-dot" aria-hidden="true" />Active Working Budget</div>
              <div className="n">${(activeBudget / 1e6).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}M</div>
            </div>
          </div>
        </div>
      </section>
      <div className="two-col">
        <section className="card">
          <h2 className="card-title">Status of Work per SFA</h2>
          <SfaStatusChart cells={bySfaStatus} />
        </section>
        <section className="card">
          <h2 className="card-title">Active Work by Stage</h2>
          <StageChart byStage={activeByStage} />
        </section>
      </div>
    </>
  );
}

// --- Paged tables -------------------------------------------------------------
// Each table's columns (order, widths), sort, filters and search are personal settings: saved in the database and
// the same on any computer (see "Personal settings" in store.ts).

interface TableSpec { name: string; columns: string[]; sort: Sort; available?: string[] }
const IDEA_COLUMNS = ["ID", "Title", "SFA", "Work Type", "Archive Reason", "Principal Investigator", "Last Updated"];
export const TABLES: Record<"portfolio" | "archive" | "ideas" | "intake" | "mine", TableSpec> = {
  // Portfolio's table, active work only; the old Tracker keys are kept, unread, for rollback
  portfolio: { name: "portfolio", columns: PORTFOLIO_COLUMNS, sort: { col: "Last Updated", dir: -1 } },
  // The Archive's table: closed work, with its own saved settings
  archive: { name: "archive", columns: ARCHIVE_COLUMNS, sort: { col: "Last Updated", dir: -1 } },
  // The Idea Bank's table: Future Potential work only, with its own saved settings
  ideas: { name: "ideas", columns: IDEA_COLUMNS, sort: { col: "Last Updated", dir: -1 } },
  intake: { name: "intake", columns: INTAKE_COLUMNS, sort: { col: "ID", dir: 1 } },
  // proposers can't add OSDI's internal columns (scores, priorities, notes)
  mine: { name: "mine", columns: PROPOSERS_SEE_EVALUATION ? MY_COLUMNS : MY_COLUMNS.filter((c) => c !== "Status" && c !== "Stage"),
    sort: { col: "ID", dir: 1 },
    available: ALL_COLUMNS.filter((c) => !fieldDef(c)?.internal && !["Strategic Score", "Next step", "Days in stage"].includes(c)) },
};

function cleanFilters(v: unknown): FilterState {
  const f = v as Partial<FilterState> | null;
  if (!f || typeof f !== "object" || typeof f.picked !== "object" || !f.picked) return emptyFilters;
  const picked = Object.fromEntries(Object.entries(f.picked).filter(([, vs]) => Array.isArray(vs)).map(([k, vs]) => [k, (vs as unknown[]).map(String)]));
  return { picked, search: typeof f.search === "string" ? f.search : "" };
}
const cleanSort = (v: unknown): Sort | null => {
  const s = v as Sort | null;
  return s && typeof s.col === "string" && (s.dir === 1 || s.dir === -1) ? { col: s.col, dir: s.dir } : null;
};
const cleanWidths = (v: unknown): Record<string, number> => (v && typeof v === "object" && !Array.isArray(v)
  ? Object.fromEntries(Object.entries(v).filter(([, w]) => typeof w === "number" && w >= 40 && w <= 1200)) as Record<string, number> : {});
const noFilters = (f: FilterState) => !f.search.trim() && Object.values(f.picked).every((vs) => !vs.length);

/** "HITS 2 · ASSET 5": every SFA's rank, for the core team's SFA Priority column. */
export function ranksText(v: Value | undefined): string | null {
  if (!isPerSfa(v)) return null;
  const parts = SFAS.filter((s) => typeof v[s] === "number").map((s) => `${s} ${v[s]}`);
  return parts.length ? parts.join(" · ") : null;
}

/** Where each list was (its page number), for this session only: coming back from a proposal lands on the same page. */
const pageMemory = new Map<string, number>();

/** Filters, order, columns and page of one table, and the database's answer for them.
 * `ranks`: Portfolio's SFA Priority, for one SFA (a manager's own, or the one the core team picked to sort by).
 * `fixed`: filters that belong to the view, applied over the saved ones and never saved.
 * `view`: what this view leaves out without losing it: columns not shown (`hide`) and saved filters not applied
 * (`drop`); `memo` names the view for the remembered page number. */
function useTable(person: string, spec: TableSpec, vis: Visibility | undefined, phase: Phase | null,
  ranks?: { sfa: string; showAll: boolean }, fixed?: Record<string, string[]>,
  view: { hide?: string[]; drop?: string[]; memo?: string } = {}) {
  const ready = usePrefsReady(person);
  const [savedFilters, saveFilters] = usePref<unknown>(person, `filters.${spec.name}`, null);
  const [savedSort, saveSort] = usePref<unknown>(person, `sort.${spec.name}`, null);
  const [savedColumns, saveColumns] = usePref<unknown>(person, `columns.${spec.name}`, null);
  const [savedWidths, saveWidths] = usePref<unknown>(person, `widths.${spec.name}`, null);
  const [savedLayout, saveLayout] = usePref<unknown>(person, `filterbar.${spec.name}`, null);
  const filters = cleanFilters(savedFilters);
  const sort = cleanSort(savedSort);
  const available = spec.available ?? ALL_COLUMNS;
  const columns = knownColumns(savedColumns, spec.columns).filter((c) => available.includes(c));
  const widths = cleanWidths(savedWidths);
  const memoKey = view.memo ? `${person}|${view.memo}` : null;
  const [page, setPageState] = useState(() => (memoKey ? pageMemory.get(memoKey) ?? 0 : 0));
  const setPage = (n: number) => { if (memoKey) pageMemory.set(memoKey, n); setPageState(n); };
  const search = useDebounced(filters.search.trim());
  // The saved filters this view applies (the ones it drops stay saved, unapplied)
  const drop = view.drop ?? [];
  const applied: FilterState = { search: filters.search, picked: Object.fromEntries(Object.entries(filters.picked).filter(([f]) => !drop.includes(f))) };
  // SFA Priority: filtering on it or sorting by it shows the column, in rank order (1 first, unranked last)
  const priorityPicked = ranks ? applied.picked[PRIORITY_FILTER] ?? [] : [];
  const rankColumn = !!ranks && (priorityPicked.length > 0 || sort?.col === "SFA Priority");
  const rankOrder = !!ranks && !sort && priorityPicked.some((v) => v !== NOT_RANKED);
  const shown = columns.filter((c) => !(view.hide ?? []).includes(c));
  const display = rankColumn && !shown.includes("SFA Priority")
    ? [...shown.slice(0, shown.indexOf("Title") + 1), "SFA Priority", ...shown.slice(shown.indexOf("Title") + 1)] : shown;
  const query: PageQuery | undefined = vis && ready ? {
    vis, phase, picked: fixed ? { ...applied.picked, ...fixed } : applied.picked, search, sort: sort ?? (rankOrder ? { col: "SFA Priority", dir: 1 } : spec.sort),
    page, pageSize: PAGE_SIZE, prioritySfa: ranks?.sfa,
  } : undefined;
  const result = useProposalPage(query);
  const data = result.data;
  // The list shrank under us (someone archived proposals): step back to the last page that exists
  useEffect(() => {
    if (data && !result.isPlaceholderData && page > 0 && page * PAGE_SIZE >= data.total) {
      setPage(Math.max(0, Math.ceil(data.total / PAGE_SIZE) - 1));
    }
  }, [data, page, result.isPlaceholderData]); // eslint-disable-line react-hooks/exhaustive-deps
  return {
    person, spec, available, applied,
    filters, setFilters: (f: FilterState) => {
      saveFilters(noFilters(f) ? null : f);
      // Picking Top 3 or Ranked sorts by SFA Priority, 1 first (unranked last), over any saved sort. Picking another
      // sort afterwards keeps the filter; the choice is saved with the rest of the view.
      const ranked = (picked: Record<string, string[]>) => (picked[PRIORITY_FILTER] ?? []).filter((v) => v !== NOT_RANKED).join("|");
      if (ranks && ranked(f.picked) && ranked(f.picked) !== ranked(filters.picked)) saveSort({ col: "SFA Priority", dir: 1 });
      setPage(0);
    },
    sort, setSort: (s: Sort | null) => { saveSort(s); setPage(0); },
    columns, display,
    setColumns: (c: string[]) => saveColumns(JSON.stringify(c) === JSON.stringify(spec.columns) ? null : c),
    widths, setWidth: (c: string, w: number | null) => {
      const { [c]: _old, ...rest } = widths;
      saveWidths(w === null ? (Object.keys(rest).length ? rest : null) : { ...widths, [c]: w });
    },
    resetColumns: () => { saveColumns(null); saveWidths(null); saveSort(null); setPage(0); },
    page, setPage, rankOrder, prioritySfa: ranks?.sfa,
    /** Which filters this person keeps in the toolbar (null = the page's default); the rest sit under More Filters */
    filterLayout: Array.isArray(savedLayout) ? savedLayout.filter((f): f is string => typeof f === "string") : null,
    setFilterLayout: (fields: string[] | null) => saveLayout(fields),
    /** the answer may still change: a search being typed, or a query on its way */
    settling: search !== filters.search.trim() || result.isFetching || result.isPlaceholderData,
    // the SFA Priority column: the core team sees every SFA's rank, a manager their SFA's
    rows: (data?.rows ?? []).map((r) => (ranks
      ? { ...r, "SFA Priority": ranks.showAll ? ranksText(r["SFA Priority"]) : sfaValue(r["SFA Priority"], ranks.sfa) } : r)),
    total: data?.total ?? 0,
    loading: !data, busy: result.isPlaceholderData || (result.isFetching && search !== filters.search.trim()),
    error: result.error,
  };
}
type Table = ReturnType<typeof useTable>;

function TableColumns({ table }: { table: Table }) {
  return <ColumnPicker columns={table.columns} setColumns={table.setColumns} defaults={table.spec.columns}
    available={table.available} onReset={table.resetColumns} />;
}

/** What a table's filters found, in words: "12 results", or the no-match message. */
function resultWords(table: Table): string {
  if (table.total > 0) return `${table.total.toLocaleString()} result${table.total === 1 ? "" : "s"}`;
  if (noFilters(table.applied)) return "No results";
  const onlySearch = Object.values(table.applied.picked).every((vs) => !vs.length);
  return onlySearch ? `No work matches “${table.applied.search.trim()}”.` : "No work matches these filters.";
}

/** Screen readers hear the new result count when the filters, chips or search change (WCAG 4.1.3), once the answer is
 * in; never on the first load. */
function useResultAnnouncement(table: Table): string {
  const [said, setSaid] = useState("");
  const asked = JSON.stringify(table.applied);
  const last = useRef<string | null>(null);
  const waiting = useRef(false);
  const words = resultWords(table);
  const { loading, settling } = table;
  useEffect(() => {
    if (loading) return;
    if (last.current === null) { last.current = asked; return; }
    if (asked !== last.current) { last.current = asked; waiting.current = true; }
    if (waiting.current && !settling) {
      waiting.current = false;
      // the same words twice in a row are said again: empty the region first
      setSaid("");
      requestAnimationFrame(() => setSaid(words));
    }
  }, [loading, settling, asked, words]);
  return said;
}

function TableBlock({ table, empty, labels, headerExtra, viewOnly, onClear, cardMain }: {
  table: Table; empty: ReactNode; labels?: Record<string, string>; headerExtra?: Record<string, ReactNode>;
  viewOnly?: (p: Proposal) => boolean; onClear?: () => void; cardMain?: string[];
}) {
  const said = useResultAnnouncement(table);
  const status = <div className="sr-only" role="status" aria-atomic="true">{said}</div>;
  if (table.loading) return table.error ? status : <>{status}<p className="caption">Loading work…</p></>;
  // "Nothing here yet" and "nothing matches your filters" are different states (break-ui #1)
  if (table.total === 0) {
    if (noFilters(table.applied)) return <>{status}<Message kind="info">{empty}</Message></>;
    const search = table.applied.search.trim();
    const onlySearch = Object.values(table.applied.picked).every((vs) => !vs.length);
    return (
      <>
        {status}
        <Message kind="info" className="no-match">
          {onlySearch ? <>No work matches “{search}”.</> : "No work matches these filters."}{" "}
          <button type="button" className="btn-tertiary usa-button usa-button--unstyled"
            onClick={onClear ?? (() => table.setFilters(emptyFilters))}>Clear Filters</button>
        </Message>
      </>
    );
  }
  return (
    <>
      {status}
      <ProposalTable rows={table.rows} columns={table.display} sort={table.sort} onSort={table.setSort} busy={table.busy}
        labels={labels} headerExtra={headerExtra} onReorder={table.setColumns} widths={table.widths} onResize={table.setWidth} viewOnly={viewOnly}
        cardMain={cardMain} />
      <Pager page={table.page} pageSize={PAGE_SIZE} total={table.total} setPage={table.setPage} />
    </>
  );
}

// --- Portfolio's switches ------------------------------------------------------

/** "My work types": the Chief Technologist and Chief Architect see every proposal, but their Tracker starts focused on
 * their own work types. A personal setting (on by default). */
function useWorkTypeFocus(person: string) {
  const types = focusWorkTypes(person);
  const [on, set] = usePref(person, "switch.myWorkTypes", true);
  return { types, on: !!types && on !== false, set: (next: boolean) => set(next) };
}

/** "All SFAs": an SFA manager's Tracker and Archive start on their own SFAs; they can switch on every SFA's proposals
 * to view them (read-only outside their SFAs). A personal setting (off by default). */
function useAllSfas(person: string) {
  const allowed = canViewAllSfas(person);
  const [on, set] = usePref(person, "switch.allSfas", false);
  return { allowed, on: allowed && on === true, set: (next: boolean) => set(next) };
}

// --- My queue: what needs this person now ---------------------------------------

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

// --- Permissions --------------------------------------------------------------

function VisibleCount({ person, access }: { person: string; access: Access }) {
  const count = useVisibleCount(visibilityFor(person, access));
  return <div className="perm-name">{count.data?.toLocaleString() ?? "…"}</div>;
}

export function Permissions({ title = "Permissions" }: PageProps & { title?: string }) {
  const access = useAccess();
  const [problem, setProblem] = useState<string | null>(null);
  if (!access.data) return <><h1>{title}</h1><LoadError error={access.error} /></>;
  const current = access.data;
  async function change(name: string, sfas: string[]) {
    try {
      await saveAccess(current, name, SFAS.filter((s) => sfas.includes(s)));
      setProblem(null);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <>
      <h1>{title}</h1>
      {problem && <Message kind="error">{problem}</Message>}
      <div className="perm-grid">
        <div className="perm-head">Person</div><div className="perm-head">Role</div>
        <div className="perm-head">Manages (SFAs)</div><div className="perm-head">Work Managed</div>
        {Object.entries(PEOPLE).map(([name, info]) => (
          <div key={name} className="perm-row">
            <div className="perm-name">{name}{isCoreTeam(name) && <div className="perm-note">OSDI Core Team</div>}</div>
            <div className="perm-role">{info.title}</div>
            <div>
              {info.sees === "all" || isCoreTeam(name) ? (
                <>
                  {SFAS.map((s) => <Bubble key={s} field="SFA" value={s} />)}
                  <div className="perm-note">All work</div>
                </>
              ) : info.sees === "own" ? (
                <Bubble field="" value="Own work only" />
              ) : (
                <>
                  <Pills field="SFA" options={SFAS} picked={current[name] ?? []} onChange={(v) => change(name, v)} />
                  {info.sees["Work Type"] && <div className="perm-note">Work types: {info.sees["Work Type"].join(", ")}</div>}
                </>
              )}
            </div>
            <VisibleCount person={name} access={current} />
          </div>
        ))}
      </div>
    </>
  );
}

// --- Lists (dropdown options people can add to) -------------------------------

export function ListsPage({ flash, title = "Lists" }: PageProps & { title?: string }) {
  const lists = useLists();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  if (!lists.data) return <><h1>{title}</h1><LoadError error={lists.error} /></>;
  const state = lists.data;
  const active = (name: ListName) => state.active[name] ?? [];
  const inactive = (name: ListName) => state.inactive[name] ?? [];
  async function add(name: ListName) {
    const option = (drafts[name] ?? "").trim();
    if (!option) return;
    const same = (o: string) => o.toLowerCase() === option.toLowerCase();
    if (active(name).some(same)) { flash(`“${option}” is already in ${name}.`, "warn"); return; }
    if (same(NOT_SET)) { flash(NOT_SET_REFUSED, "warn"); return; }   // a reserved filter option
    setDrafts({ ...drafts, [name]: "" });
    // Adding a deactivated option brings it back
    await saveList(state, name, [...active(name), inactive(name).find(same) ?? option], inactive(name).filter((o) => !same(o)));
    flash(`Added “${option}” to ${name}.`);
  }
  async function deactivate(name: ListName, option: string) {
    await saveList(state, name, active(name).filter((o) => o !== option), [...inactive(name), option]);
    flash(`Deactivated “${option}” in ${name}. Work items that already use it keep it; it's no longer offered.`);
  }
  async function reactivate(name: ListName, option: string) {
    await saveList(state, name, [...active(name), option], inactive(name).filter((o) => o !== option));
    flash(`Reactivated “${option}” in ${name}.`);
  }
  return (
    <>
      <h1>{title}</h1>
      <div className="lists-grid">
        {(Object.keys(DEFAULT_LISTS) as ListName[]).map((name) => (
          <section key={name} className="card list-card">
            <h2 className="card-title">{name}<span className="badge usa-tag plain"><span className="sr-only">, </span>{active(name).length}<span className="sr-only"> active</span></span></h2>
            <FlipList className="chips" listKey={active(name).join("|")}>
              {active(name).map((o) => (
                <button key={o} data-flip={o} className="chip" title={`Deactivate ${o}`} aria-label={`Deactivate ${o}`} onClick={() => deactivate(name, o)}>
                  {o} <Icon name="close" size={14} />
                </button>
              ))}
            </FlipList>
            {inactive(name).length > 0 && (
              <details className="inactive-options">
                <summary className="caption">{inactive(name).length} deactivated</summary>
                <div className="chips">
                  {inactive(name).map((o) => (
                    <button key={o} className="chip off" title={`Reactivate ${o}`} onClick={() => reactivate(name, o)}>
                      {o} <Icon name="add" size={14} />
                    </button>
                  ))}
                </div>
              </details>
            )}
            <form className="add-option" onSubmit={(e) => { e.preventDefault(); add(name); }}>
              <input className="usa-input" type="text" placeholder="New option" maxLength={80} value={drafts[name] ?? ""}
                aria-label={`New option for ${name}`} onChange={(e) => setDrafts({ ...drafts, [name]: e.target.value })} />
              <button type="submit" className="btn usa-button usa-button--outline"><Icon name="add" /> Add Option</button>
            </form>
          </section>
        ))}
      </div>
    </>
  );
}

// --- My Proposals -------------------------------------------------------------

/** My proposals: a proposer's own list, with "Submit a proposal" as the page's primary button. The form's open state is
 * the address (#/mine/new), so the header's "Submit a proposal" opens it from anywhere. */
export function MyProposals({ person, flash, title = "My Work", formOpen, setFormOpen }: PageProps & {
  title?: string; formOpen?: boolean; setFormOpen?: (open: boolean) => void;
}) {
  const access = useAccess();
  const table = useTable(person, TABLES.mine, visibilityFor(person, access.data), null);
  const [ownOpen, setOwnOpen] = useState(false);
  const open = formOpen ?? ownOpen;
  const setOpen = setFormOpen ?? setOwnOpen;
  return (
    <>
      <div className="page-head">
        <h1>{title}</h1>
        <div className="toolbar-end">
          {table.total > 0 && <TableColumns table={table} />}
          {!open && <button type="button" className="btn primary usa-button" onClick={() => setOpen(true)}><Icon name="add" /> Submit Work</button>}
        </div>
      </div>
      <Expand open={open}>
        <NewProposalForm person={person} flash={flash} onClose={() => setOpen(false)} />
      </Expand>
      <LoadError error={table.error} />
      <TableBlock table={table} empty="You haven't submitted any work yet." />
    </>
  );
}

/** The intake form. `staff`: the Core Team or an SFA manager submitting from Portfolio, with the Principal Investigator
 * first (their own name to start). Submitted By is always the person submitting: they may edit it while it's Pending,
 * whoever the PI is. */
function NewProposalForm({ person, flash, onClose, staff = false }: PageProps & { onClose: () => void; staff?: boolean }) {
  const [sfa, setSfa] = useState("");
  const [pi, setPi] = useState(person);
  const [values, setValues] = useState(() => initialValues(fieldsIn("proposal")));
  const [error, setError] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const piHelp = useId();
  const errorId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  // The fields the error names: their inputs are marked invalid and point at the error; focus goes to the first
  const invalid = error ? [...(staff && !pi.trim() ? ["Principal Investigator"] : []),
    ...fieldsIn("proposal").map((f) => f.name).filter((n) => error.includes(n))] : [];
  const fail = (message: string) => {
    setError(message);
    requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
  };
  async function submit() {
    if (staff && !pi.trim()) { fail("Enter the Principal Investigator."); return; }
    try {
      const created = await submitProposal(person, cleanedProposal(values), sfa || NOT_SURE, {}, staff ? pi.trim() : person);
      const problems = await uploadAttachments(created.ID, person, attachments);
      const files = (attachments.length ? ` ${attachments.length - problems.length} of ${attachments.length} attachments added.` : "")
        + (problems.length ? " " + problems.join(" ") : "");
      if (staff) {
        flash(`Submitted. Work ${created.ID} is waiting for intake review.${files}`, problems.length ? "warn" : "ok",
          { undo: () => { location.hash = proposalHref(created.ID); }, label: "Open it" });
      } else {
        flash(`${SUBMITTED_MESSAGE} (“${created.Title}” is Work ${created.ID}.)${files}`, problems.length ? "warn" : "ok");
      }
      setAttachments([]);
      setValues(initialValues(fieldsIn("proposal")));
      setSfa("");
      setError(null);
      onClose();
    } catch (e) {
      fail(errorText(e));
    }
  }
  const piBad = invalid.includes("Principal Investigator");
  return (
    // On New proposal the page's h1 names the form; under My proposals the card has its own heading
    <section className="card new-proposal" aria-labelledby={staff ? undefined : "new-proposal-title"} aria-label={staff ? "Work item form" : undefined}>
      {!staff && <h2 className="card-title" id="new-proposal-title">Submit Work</h2>}
      <p className="caption required-note"><span aria-hidden="true">*</span> required</p>
      <form className="form" noValidate ref={formRef} onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <InvalidContext.Provider value={{ names: invalid, describedBy: errorId }}>
        {staff && (
          <div className="input-box">
            <label className="input-label" htmlFor={`${piHelp}-pi`}>Principal Investigator *</label>
            <input className="usa-input" id={`${piHelp}-pi`} type="text" required maxLength={200} value={pi}
              aria-invalid={piBad ? true : undefined} aria-describedby={piBad ? `${piHelp} ${errorId}` : piHelp}
              onChange={(e) => setPi(e.target.value)} />
            <span className="help" id={piHelp}>You can still edit it while it's Pending, whoever the PI is.</span>
          </div>
        )}
        <label className="input-box">
          <span className="input-label">SFA (your best guess)</span>
          <select value={sfa} onChange={(e) => setSfa(e.target.value)} className={"usa-select" + (sfa ? "" : " placeholder")}>
            <option value="">Choose</option>
            {[...SFAS, NOT_SURE].map((o) => <option key={o}>{o}</option>)}
          </select>
        </label>
        <IntakeFields values={values} setValues={setValues} />
        <AttachmentsStep items={attachments} setItems={setAttachments} />
        </InvalidContext.Provider>
        {error && <div id={errorId}><Message kind="error">{error}</Message></div>}
        <div className="form-actions submit-actions">
          <button type="submit" className="btn primary usa-button">Submit Work</button>
          <button type="button" className="btn usa-button usa-button--outline" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </section>
  );
}

// --- Portfolio, the Archive and the Idea bank -------------------------------------
// Portfolio is active work only; closed work (Completed, Rejected, Future Potential) is the Archive, its own page with
// its own saved settings, as before the redesign. The Idea bank
// is Future Potential on its own. Pending Intake rows are on none of them.

/** Saved filters Portfolio never applies: Status is the Archive's (a Status the one-time settings migration copied into
 * Portfolio's filters stays saved, unapplied) */
const PORTFOLIO_DROPS = ["Status"];

/** "All SFAs" beside a page's heading (an SFA manager's switch; see useAllSfas) */
function AllSfasSwitch({ allSfas, onChange }: { allSfas: ReturnType<typeof useAllSfas>; onChange: () => void }) {
  if (!allSfas.allowed) return null;
  return (
    <label className="toggle">
      <input type="checkbox" role="switch" checked={allSfas.on} onChange={(e) => { allSfas.set(e.target.checked); onChange(); }} />
      <span className="toggle-track" aria-hidden="true"><span /></span>
      All SFAs
    </label>
  );
}

export function Portfolio({ person, flash, segment }: PageProps & { segment: string }) {
  if (segment === "new") return <NewProposalPage person={person} flash={flash} />;
  return <PortfolioTable person={person} flash={flash} />;
}

function PortfolioTable({ person }: PageProps) {
  const access = useAccess();
  const lists = useListOptions();
  const focus = useWorkTypeFocus(person);
  const allSfas = useAllSfas(person);
  const own = visibilityFor(person, access.data);
  const vis = own && allSfas.on ? SEE_ALL : own;
  // SFA Priority is per SFA: a manager sees their own SFA's rank; the core team sees every SFA's and picks which to sort by
  const mySfas = viewerSfas(person, access.data);
  const [pickedSfa, setPickedSfa] = usePref<string | null>(person, "tracker.prioritySfa", null);
  const pickable = mySfas === null || allSfas.on ? SFAS : mySfas;
  const prioritySfa = pickedSfa && pickable.includes(pickedSfa) ? pickedSfa : (mySfas?.[0] ?? SFAS[0]);
  const showAllRanks = mySfas === null;
  const table = useTable(person, TABLES.portfolio, vis && focus.on ? { ...vis, workTypes: focus.types } : vis, "active",
    { sfa: prioritySfa, showAll: showAllRanks }, undefined, { hide: CLOSED_ONLY_COLUMNS, drop: PORTFOLIO_DROPS, memo: "portfolio" });
  // The header says "sorted by" only while the table really is in that SFA's rank order (a sort, or Top 3 / Ranked)
  const sortedByRank = table.sort?.col === "SFA Priority" || table.rankOrder;
  const filters: [string, string[]][] = [["SFA", SFAS], ["Stage", stageLabels()], ["Work Type", WORK_TYPES],
    ["Budget Source", [...lists["Budget Sources"], NOT_SET]]];
  const more: [string, string[]][] = [["AO or Directed", AO_OR_DIRECTED], ["Push/Pull", PUSH_PULL],
    ["Sponsor Area / Target", lists["Sponsor Areas"]], ["Capabilities", lists.Capabilities], [PRIORITY_FILTER, PRIORITY_OPTIONS],
    [NEXT_STEP_FILTER, [READY, NEEDS_WORK]], [OVER_BUDGET_FILTER, [OVER_BUDGET]]];
  const known = new Set([...filters, ...more].map(([f]) => f));
  const clearShown = () => table.setFilters({ search: "", picked: Object.fromEntries(Object.entries(table.filters.picked).filter(([f]) => !known.has(f))) });
  // With "All SFAs" on, proposals outside the manager's SFAs are view only
  const viewOnly = allSfas.on && mySfas ? (p: Proposal) => !asList(p.SFA).some((s) => mySfas.includes(s)) : undefined;
  // One picker, two places: inside the SFA Priority header, and (phones, where the header is hidden) in the Filters panel
  const sfaPicker = (phone: boolean) => pickable.length > 1 ? (
    <label className={phone ? "sfa-sort-phone" : "priority-sfa"}>
      <span className={phone ? "input-label" : "sr-only"}>{showAllRanks ? "Sort SFA Priority by" : "SFA Priority for"}</span>
      <select className="usa-select" value={prioritySfa}
        onChange={(e) => { setPickedSfa(e.target.value); table.setSort({ col: "SFA Priority", dir: 1 }); }}>
        {pickable.map((x) => <option key={x}>{x}</option>)}
      </select>
    </label>
  ) : null;
  const empty = allSfas.allowed && !allSfas.on && mySfas?.length
    ? `Nothing in ${mySfas.join(" or ")} yet. Switch on All SFAs to see every SFA's work (view only).`
    : "No active work yet. Accepted work appears here.";
  return (
    <>
      <div className="page-head">
        <h1>Work Tracker</h1>
        <div className="scope-switches">
          <AllSfasSwitch allSfas={allSfas} onChange={() => table.setPage(0)} />
          {focus.types && (
            <label className="toggle">
              <input type="checkbox" role="switch" checked={focus.on} onChange={(e) => { focus.set(e.target.checked); table.setPage(0); }} />
              <span className="toggle-track" aria-hidden="true"><span /></span>
              My Work Types
            </label>
          )}
        </div>
      </div>
      <OwnPending person={person} />
      <FilterBar filters={filters} more={more} state={table.filters} setState={table.setFilters} extra={sfaPicker(true)}
        layout={table.filterLayout} setLayout={table.setFilterLayout}
        end={<>
          <span className="columns-slot"><TableColumns table={table} /></span>
          <a className="btn primary usa-button new-proposal-btn" href="#/portfolio/new"><Icon name="add" /> New Item</a>
        </>} />
      <LoadError error={table.error ?? access.error} />
      <TableBlock table={table} empty={empty} viewOnly={viewOnly} onClear={clearShown}
        labels={{ "SFA Priority": showAllRanks && sortedByRank ? `SFA Priority (sorted by ${prioritySfa})` : `SFA Priority (${prioritySfa})` }}
        headerExtra={pickable.length > 1 ? { "SFA Priority": sfaPicker(false) } : undefined} />
    </>
  );
}

/** The Archive's phone cards lead with why a proposal closed (Portfolio's lead with where it is) */
const ARCHIVE_CARD = ["Title", "SFA", "Status", "Archive Reason"];

/** The Archive (#/archive): every closed proposal (Completed, Rejected, Future Potential) in one table, as before the
 * redesign: a Status filter, the Archive Reason column, and its own saved settings (the *.archive keys;
 * it never reads or writes Portfolio's). Same toolbar as Portfolio, without New proposal. */
export function Archive({ person }: PageProps) {
  const access = useAccess();
  const lists = useListOptions();
  const allSfas = useAllSfas(person);
  const own = visibilityFor(person, access.data);
  const vis = own && allSfas.on ? SEE_ALL : own;
  const mySfas = viewerSfas(person, access.data);
  const table = useTable(person, TABLES.archive, vis, "archive", undefined, undefined, { memo: "archive" });
  const filters: [string, string[]][] = [["Status", CLOSED_STATUSES], ["SFA", SFAS], ["Work Type", WORK_TYPES]];
  const more: [string, string[]][] = [["Capabilities", lists.Capabilities], ["AO or Directed", AO_OR_DIRECTED],
    ["Push/Pull", PUSH_PULL], ["Sponsor Area / Target", lists["Sponsor Areas"]]];
  const known = new Set([...filters, ...more].map(([f]) => f));
  const clearShown = () => table.setFilters({ search: "", picked: Object.fromEntries(Object.entries(table.filters.picked).filter(([f]) => !known.has(f))) });
  const viewOnly = allSfas.on && mySfas ? (p: Proposal) => !asList(p.SFA).some((s) => mySfas.includes(s)) : undefined;
  const empty = allSfas.allowed && !allSfas.on && mySfas?.length
    ? `Nothing in ${mySfas.join(" or ")} is closed yet. Switch on All SFAs to see every SFA's closed work (view only).`
    : "Nothing is closed yet.";
  return (
    <>
      <div className="page-head">
        <h1>Archive</h1>
        <div className="scope-switches">
          <AllSfasSwitch allSfas={allSfas} onChange={() => table.setPage(0)} />
        </div>
      </div>
      <FilterBar filters={filters} more={more} state={table.filters} setState={table.setFilters}
        layout={table.filterLayout} setLayout={table.setFilterLayout}
        end={<span className="columns-slot"><TableColumns table={table} /></span>} />
      <LoadError error={table.error ?? access.error} />
      <TableBlock table={table} empty={empty} viewOnly={viewOnly} onClear={clearShown} cardMain={ARCHIVE_CARD} />
    </>
  );
}

/** "1 proposal you submitted is waiting for intake review": a person's own Pending submissions, which Portfolio never
 * lists. Only their own, which they may already open. */
function OwnPending({ person }: { person: string }) {
  const mine = useProposalPage({ vis: SEE_ALL, submittedBy: person, phase: "intake", picked: {}, search: "",
    sort: { col: "ID", dir: -1 }, page: 0, pageSize: 5 });
  const rows = mine.data?.rows ?? [];
  const n = mine.data?.total ?? 0;
  if (!n) return null;
  return (
    <Message kind="info" className="own-pending">
      {n === 1 ? "1 work item you submitted is" : `${n} work items you submitted are`} waiting for intake review:{" "}
      {rows.map((p, i) => <span key={p.ID}>{i > 0 && ", "}<a href={proposalHref(p.ID)}>#{p.ID} {String(p.Title)}</a></span>)}
      {n > rows.length && ` and ${n - rows.length} more`}.
    </Message>
  );
}

/** New proposal (#/portfolio/new): the Core Team and SFA managers submit as themselves. The
 * proposal waits in Intake like any other; whoever is its PI may edit it while it's Pending. */
function NewProposalPage({ person, flash }: PageProps) {
  const done = () => { location.hash = "#/portfolio"; };
  return (
    <>
      <a className="back-link" href="#/portfolio"><Icon name="back" size={16} /> Back to Work Tracker</a>
      <h1>New Item</h1>
      <NewProposalForm person={person} flash={flash} onClose={done} staff />
    </>
  );
}

/** The Idea Bank: work parked as Future Potential, with the same toolbar as the Work Tracker and the Archive.
 * Return to Intake stays on the work item's page (Core Team). */
export function IdeaBank({ person }: PageProps) {
  const access = useAccess();
  const lists = useListOptions();
  const allSfas = useAllSfas(person);
  const own = visibilityFor(person, access.data);
  const vis = own && allSfas.on ? SEE_ALL : own;
  const mySfas = viewerSfas(person, access.data);
  const table = useTable(person, TABLES.ideas, vis, "archive", undefined, { Status: ["Future Potential"] }, { memo: "ideas", drop: ["Status"] });
  const filters: [string, string[]][] = [["SFA", SFAS], ["Work Type", WORK_TYPES], ["Sponsor Area / Target", lists["Sponsor Areas"]]];
  const more: [string, string[]][] = [["Capabilities", lists.Capabilities], ["AO or Directed", AO_OR_DIRECTED], ["Push/Pull", PUSH_PULL]];
  const known = new Set([...filters, ...more].map(([f]) => f));
  const clearShown = () => table.setFilters({ search: "", picked: Object.fromEntries(Object.entries(table.filters.picked).filter(([f]) => !known.has(f))) });
  const viewOnly = allSfas.on && mySfas ? (p: Proposal) => !asList(p.SFA).some((s) => mySfas.includes(s)) : undefined;
  const empty = allSfas.allowed && !allSfas.on && mySfas?.length
    ? `No ideas parked in ${mySfas.join(" or ")}. Switch on All SFAs to see every SFA's ideas (view only).`
    : "No ideas are parked as Future Potential.";
  return (
    <>
      <div className="page-head">
        <h1>Idea Bank</h1>
        <div className="scope-switches">
          <AllSfasSwitch allSfas={allSfas} onChange={() => table.setPage(0)} />
        </div>
      </div>
      <FilterBar filters={filters} more={more} state={table.filters} setState={table.setFilters}
        layout={table.filterLayout} setLayout={table.setFilterLayout}
        end={<span className="columns-slot"><TableColumns table={table} /></span>} />
      <LoadError error={table.error ?? access.error} />
      <TableBlock table={table} empty={empty} viewOnly={viewOnly} onClear={clearShown} cardMain={ARCHIVE_CARD} />
    </>
  );
}

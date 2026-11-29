// The list tables (Work Tracker, Archive, Idea Bank, Intake, My Work): saved filters, sort, columns and paging per
// person (useTable), the table with its empty states (TableBlock), and the scope switches (All SFAs, My Work Types).
import { ReactNode, useEffect, useRef, useState } from "react";
import {
  ARCHIVE_COLUMNS, INTAKE_COLUMNS, MY_COLUMNS, PORTFOLIO_COLUMNS, PROPOSERS_SEE_EVALUATION, SFAS,
} from "../config";
import {
  ColumnPicker, Message, Pager, ProposalTable, emptyFilters, ALL_COLUMNS, FilterState, knownColumns, useDebounced,
} from "../components";
import { Proposal, Value, Visibility, fieldDef, focusWorkTypes, isPerSfa, canViewAllSfas, sfaValue } from "../logic";
import { NOT_RANKED, PRIORITY_FILTER, PageQuery, Phase, Sort, usePref, usePrefsReady, useProposalPage } from "../store";
import { PAGE_SIZE } from "./shared";

// --- Paged tables -------------------------------------------------------------
// Each table's columns (order, widths), sort, filters and search are personal settings: saved in the database and
// the same on any computer (see src/store/prefs.ts).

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

/** Filters, order, columns and page of one table, and the database's answer for them. `ranks`: */
export function useTable(person: string, spec: TableSpec, vis: Visibility | undefined, phase: Phase | null,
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

export function TableColumns({ table }: { table: Table }) {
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

export function TableBlock({ table, empty, labels, headerExtra, viewOnly, onClear, cardMain }: {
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
export function useWorkTypeFocus(person: string) {
  const types = focusWorkTypes(person);
  const [on, set] = usePref(person, "switch.myWorkTypes", true);
  return { types, on: !!types && on !== false, set: (next: boolean) => set(next) };
}

/** "All SFAs": an SFA manager's Tracker and Archive start on their own SFAs; they can switch on every SFA's proposals
 * to view them (read-only outside their SFAs). A personal setting (off by default). */
export function useAllSfas(person: string) {
  const allowed = canViewAllSfas(person);
  const [on, set] = usePref(person, "switch.allSfas", false);
  return { allowed, on: allowed && on === true, set: (next: boolean) => set(next) };
}

/** "All SFAs" beside a page's heading (an SFA manager's switch; see useAllSfas) */
export function AllSfasSwitch({ allSfas, onChange }: { allSfas: ReturnType<typeof useAllSfas>; onChange: () => void }) {
  if (!allSfas.allowed) return null;
  return (
    <label className="toggle">
      <input type="checkbox" role="switch" checked={allSfas.on} onChange={(e) => { allSfas.set(e.target.checked); onChange(); }} />
      <span className="toggle-track" aria-hidden="true"><span /></span>
      All SFAs
    </label>
  );
}

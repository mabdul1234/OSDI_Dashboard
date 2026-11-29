// WORK TRACKER: every active work item, with filters, columns, SFA Priority sorting and New Item.
import { AO_OR_DIRECTED, CLOSED_ONLY_COLUMNS, PUSH_PULL, SFAS, WORK_TYPES } from "../config";
import { proposalHref, FilterBar, Icon, Message, useListOptions } from "../components";
import { Proposal, SEE_ALL, asList, visibilityFor } from "../logic";
import { stageLabels, viewerSfas } from "../workflow-rules";
import {
  NEEDS_WORK, NEXT_STEP_FILTER, NOT_SET, OVER_BUDGET, OVER_BUDGET_FILTER, PRIORITY_FILTER, PRIORITY_OPTIONS, READY,
  useAccess, usePref, useProposalPage,
} from "../store";
import { NewProposalForm } from "./my-work";
import { LoadError, PageProps } from "./shared";
import { AllSfasSwitch, TABLES, TableBlock, TableColumns, useAllSfas, useTable, useWorkTypeFocus } from "./table";


/** Saved filters Portfolio never applies: Status is the Archive's (a Status the one-time settings migration copied into
 * Portfolio's filters stays saved, unapplied) */
const PORTFOLIO_DROPS = ["Status"];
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
    ? `Nothing in ${mySfas.join(" or ")} yet.`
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

// ARCHIVE (closed work: Completed, Rejected, Future Potential) and IDEA BANK (Future Potential only).
import { AO_OR_DIRECTED, CLOSED_STATUSES, PUSH_PULL, SFAS, WORK_TYPES } from "../config";
import { FilterBar, useListOptions } from "../components";
import { Proposal, SEE_ALL, asList, visibilityFor } from "../logic";
import { viewerSfas } from "../workflow-rules";
import { useAccess } from "../store";
import { LoadError, PageProps } from "./shared";
import { AllSfasSwitch, TABLES, TableBlock, TableColumns, useAllSfas, useTable } from "./table";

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
    ? `Nothing in ${mySfas.join(" or ")} is closed yet.`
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
    ? `No ideas parked in ${mySfas.join(" or ")}.`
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

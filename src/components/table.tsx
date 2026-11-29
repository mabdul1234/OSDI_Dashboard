// The work item table used on every list page (sorting, movable and resizable columns, phone cards), the Edit
// Columns menu, and the pager under a table.
import { ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { COLUMN_LABELS, COMPUTED_COLUMNS, FIELDS, Field, PENDING_INTAKE, PENDING_LABEL, SECTIONS } from "../config";
import {
  Proposal, Value, asList, fieldDef, formatDate, formatMoney, isDateField, maturityOf, safeUrl, strategicScore,
  toneOf, dashed,
} from "../logic";
import { Sort, isSortable } from "../store";
import { ScoreChip, proposalHref } from "./basics";
import { BUBBLE_FIELDS } from "./fields";
import { Popover } from "./filters";

// --- Table --------------------------------------------------------------------

function cell(name: string, row: Proposal): ReactNode {
  if (name === "Strategic Score") return <ScoreChip proposal={row} />;
  if (name === "Maturity") return maturityOf(row) === "—" ? <span className="empty">—</span> : maturityOf(row);
  if (name === "Next step") {
    const step = String(row["Next step"] ?? "—");
    const tone = step === "Ready to advance" ? "ready" : step === "Decision needed" ? "gate" : / left$/.test(step) ? "work" : "";
    return step === "—" ? <span className="empty">—</span> : <span className={`step-chip usa-tag ${tone}`}>{step}</span>;
  }
  const value = name === "ID" ? row.ID : row[name];
  if (name === "Stage" && value) return dashed(value);
  if (name === "Title") return <a href={proposalHref(row.ID)} className="row-link" tabIndex={-1} onClick={(e) => e.stopPropagation()}>{String(value)}</a>;
  const list = asList(value as Value);
  if (!list.length) return <span className="empty">—</span>;
  if (name === "Status" && value === PENDING_INTAKE) return <span className="cell-pill usa-tag pending">{PENDING_LABEL}</span>;
  if (BUBBLE_FIELDS.includes(name)) {
    return list.map((v) => <span key={v} className="cell-pill usa-tag" style={{ background: toneOf(name, v).tint, color: toneOf(name, v).ink }}>{dashed(v)}</span>);
  }
  if (Array.isArray(value)) return value.join(", ");
  const type = fieldDef(name)?.type;
  if (type === "money") return formatMoney(value as Value);
  if (type === "url") {
    const href = safeUrl(value as Value);
    return href ? <a href={href} target="_blank" rel="noopener noreferrer" className="link" onClick={(e) => e.stopPropagation()}>Link</a> : String(value);
  }
  if (isDateField(name)) return formatDate(value as Value);
  return String(value);
}

/** A cell with nothing to show (an empty value, "—", or a score not given yet): hidden on phone cards. */
function isEmptyCell(name: string, row: Proposal): boolean {
  if (name === "Title" || name === "ID") return false;
  if (name === "Strategic Score") return strategicScore(row).score === null;
  if (name === "Maturity") return maturityOf(row) === "—";
  if (name === "Next step") return !row["Next step"] || row["Next step"] === "—";
  return !asList((name === "ID" ? row.ID : row[name]) as Value).length;
}
/** On a phone, each row is a card showing these first; the rest open with "More" (a table may pass its own set). */
const CARD_MAIN = ["Title", "Stage", "Next step", "SFA", "Working Budget"];

function isNumeric(name: string): boolean {
  return name === "ID" || name === "Days in stage" || ["money", "number", "score"].includes(fieldDef(name)?.type ?? "");
}

const openProposal = (id: number) => { location.hash = proposalHref(id); };

/** Move column `from` next to column `to` (before it, or after it). */
export function moveColumn(columns: string[], from: string, to: string, after: boolean): string[] {
  if (from === to) return columns;
  const rest = columns.filter((c) => c !== from);
  const at = rest.indexOf(to);
  if (at < 0) return columns;
  rest.splice(at + (after ? 1 : 0), 0, from);
  return rest;
}

const MIN_WIDTH = 60;
const RESIZE_STEP = 16;    // one ← or → on a column's edge: --s-4
const MAX_KEY_WIDTH = 960; // the keyboard stops widening here (dragging doesn't)

/** Table where every row opens that proposal's page (click, or Tab to it and press Enter). Sorting happens in the
 * database: a header click asks for a new order (up, down, then back to the default). */
export function ProposalTable({ rows, columns, sort, onSort, busy = false, labels, headerExtra, onReorder, widths, onResize, viewOnly, cardMain }: {
  rows: Proposal[]; columns: string[]; sort: Sort | null; onSort: (sort: Sort | null) => void; busy?: boolean;
  labels?: Record<string, string>;   // header text for some columns (e.g. "SFA Priority (HITS)")
  headerExtra?: Record<string, ReactNode>;   // a control inside a header (clicks on it don't sort or drag)
  onReorder?: (columns: string[]) => void;
  widths?: Record<string, number>;
  onResize?: (column: string, width: number | null) => void;   // null: back to the default width
  viewOnly?: (row: Proposal) => boolean;  // rows this person can open but not change ("View only")
  cardMain?: string[];   // phone cards: the columns shown before "More"
}) {
  const main = new Set(cardMain ?? CARD_MAIN);
  const [dragging, setDragging] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ col: string; after: boolean } | null>(null);
  const [live, setLive] = useState<{ col: string; width: number } | null>(null); // a column being resized
  const [expanded, setExpanded] = useState<Set<number>>(new Set());              // phone cards showing "More"
  const resizing = useRef(false);
  const justResized = useRef(false);
  const clickHeader = (col: string) => {
    if (justResized.current || !isSortable(col)) return;
    onSort(!sort || sort.col !== col ? { col, dir: 1 } : sort.dir === 1 ? { col, dir: -1 } : null);
  };
  const widthOf = (c: string) => (live?.col === c ? live.width : widths?.[c]);
  const sized = (c: string) => {
    const w = widthOf(c);
    return w ? { width: w, minWidth: w, maxWidth: w } : undefined;
  };
  function startResize(e: React.PointerEvent, col: string) {
    e.preventDefault();
    e.stopPropagation();
    resizing.current = true;
    const th = (e.currentTarget as HTMLElement).parentElement!;
    const startX = e.clientX;
    const startW = th.getBoundingClientRect().width;
    let width = startW;
    const move = (ev: PointerEvent) => {
      width = Math.max(MIN_WIDTH, Math.round(startW + ev.clientX - startX));
      setLive({ col, width });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      resizing.current = false;
      justResized.current = true;
      setTimeout(() => { justResized.current = false; }, 0);
      if (Math.abs(width - startW) >= 2) onResize?.(col, width);
      setLive(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }
  /** The resize handle from the keyboard: ← and → by RESIZE_STEP, Home back to the default width. */
  function keyResize(e: React.KeyboardEvent<HTMLElement>, col: string) {
    const th = e.currentTarget.parentElement!;
    const now = widthOf(col) ?? Math.round(th.getBoundingClientRect().width);
    let next: number | null;
    if (e.key === "ArrowLeft") next = Math.max(MIN_WIDTH, now - RESIZE_STEP);
    else if (e.key === "ArrowRight") next = Math.min(Math.max(now, MAX_KEY_WIDTH), now + RESIZE_STEP);
    else if (e.key === "Home") next = null;
    else return;
    e.preventDefault();
    e.stopPropagation();
    if (next !== now) onResize?.(col, next);
  }
  const endDrag = () => { setDragging(null); setDrop(null); };
  // ID and Title stay pinned while you scroll sideways (when they lead the table); a shadow shows once you've scrolled
  const pins = columns[0] === "ID" ? (columns[1] === "Title" ? 2 : 1) : columns[0] === "Title" ? 1 : 0;
  const tableRef = useRef<HTMLTableElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  const [moreRight, setMoreRight] = useState(false);   // columns sit off to the right: a soft edge says so
  const [measured, setMeasured] = useState<Record<string, number>>({});   // each column's width, for its resize handle
  const edges = () => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    setScrolled(wrap.scrollLeft > 0);
    setMoreRight(wrap.scrollLeft + wrap.clientWidth < wrap.scrollWidth - 1);
    // the soft edge sits inside the scrollbars
    frameRef.current?.style.setProperty("--sb-x", `${wrap.offsetWidth - wrap.clientWidth - 2 * wrap.clientLeft}px`);
    frameRef.current?.style.setProperty("--sb-y", `${wrap.offsetHeight - wrap.clientHeight - 2 * wrap.clientTop}px`);
  };
  useLayoutEffect(() => {
    const first = tableRef.current?.querySelector<HTMLElement>("thead th");
    if (first) tableRef.current!.style.setProperty("--pin1", `${first.getBoundingClientRect().width}px`);
    edges();
  });
  useLayoutEffect(() => {
    if (live) return;
    const now: Record<string, number> = {};
    tableRef.current?.querySelectorAll<HTMLElement>("thead th").forEach((th) => {
      if (th.dataset.column) now[th.dataset.column] = Math.round(th.getBoundingClientRect().width);
    });
    setMeasured((was) => (JSON.stringify(now) === JSON.stringify(was) ? was : now));
  }, [live, columns, widths, rows]);
  useEffect(() => {
    window.addEventListener("resize", edges);
    return () => window.removeEventListener("resize", edges);
  }, []);   // edges reads only refs and setters
  const pinClass = (i: number) => (i < pins ? `pin pin${i}${i === pins - 1 ? " pin-edge" : ""}` : "");
  const label = (c: string) => labels?.[c] ?? COLUMN_LABELS[c] ?? c;
  return (
    <div className={"table-frame" + (moreRight ? " more-right" : "")} ref={frameRef}>
    <div className={"table-wrap fill" + (busy ? " busy" : "") + (scrolled ? " scrolled" : "")} ref={wrapRef} onScroll={edges}>
      <table className="grid usa-table usa-table--borderless usa-table--compact" ref={tableRef}>
        <thead>
          <tr>
            {columns.map((c, i) => (
              <th key={c} onClick={() => clickHeader(c)} data-column={c} style={sized(c)}
                className={[pinClass(i), isNumeric(c) ? "num" : "", isSortable(c) ? "" : "fixed", onReorder ? "movable" : "",
                  dragging === c ? "dragging" : "", drop?.col === c ? (drop.after ? "drop-after" : "drop-before") : ""].join(" ").trim()}
                aria-sort={sort?.col === c ? (sort.dir === 1 ? "ascending" : "descending") : undefined}
                draggable={!!onReorder}
                onDragStart={(e) => {
                  if (resizing.current) { e.preventDefault(); return; }
                  setDragging(c);
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", c);
                }}
                onDragOver={(e) => {
                  if (!dragging) return;
                  e.preventDefault();
                  const box = e.currentTarget.getBoundingClientRect();
                  const after = e.clientX > box.left + box.width / 2;
                  if (drop?.col !== c || drop.after !== after) setDrop({ col: c, after });
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragging && drop && onReorder) onReorder(moveColumn(columns, dragging, drop.col, drop.after));
                  endDrag();
                }}
                onDragEnd={endDrag}>
                {onReorder && <span className="grip" aria-hidden="true">⋮⋮</span>}
                {/* the button sorts from the keyboard; its click bubbles to the header's (one handler, so it fires once) */}
                {isSortable(c) ? (
                  <button type="button" className="th-sort">
                    {label(c)}{sort?.col === c && <span className="sort-arrow" aria-hidden="true">{sort.dir === 1 ? " ↑" : " ↓"}</span>}
                  </button>
                ) : label(c)}
                {headerExtra?.[c] && (
                  <span className="th-extra" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}
                    onKeyDown={(e) => e.stopPropagation()}>{headerExtra[c]}</span>
                )}
                {onResize && (
                  <span className="col-resize" role="separator"
                    tabIndex={0} aria-orientation="vertical" aria-label={`Resize ${label(c)}`}
                    aria-valuenow={widthOf(c) ?? measured[c] ?? MIN_WIDTH} aria-valuemin={MIN_WIDTH}
                    aria-valuemax={Math.max(MAX_KEY_WIDTH, widthOf(c) ?? measured[c] ?? 0)}
                    onPointerDown={(e) => startResize(e, c)} onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => keyResize(e, c)} />
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const readOnly = viewOnly?.(r) ?? false;
            const more = columns.filter((c) => !main.has(c) && c !== "ID" && !isEmptyCell(c, r)).length;
            const open = expanded.has(r.ID);
            return (
              <tr key={r.ID} tabIndex={0} className={[readOnly ? "view-only" : "", open ? "expanded" : ""].join(" ").trim() || undefined}
                aria-label={`Open Work ${r.ID}: ${r.Title}${readOnly ? " (view only)" : ""}`}
                onClick={() => openProposal(r.ID)}
                onKeyDown={(e) => { if (e.key === "Enter") openProposal(r.ID); }}>
                {columns.map((c, i) => (
                  <td key={c} className={[pinClass(i), isNumeric(c) ? "num" : "", main.has(c) ? "card-main" : "card-more"].join(" ").trim()}
                    style={sized(c)} data-label={label(c)} data-column={c} data-empty={isEmptyCell(c, r) ? "" : undefined}
                    title={c === "Title" ? String(r.Title ?? "") : undefined}>
                    {cell(c, r)}
                    {c === "Title" && readOnly && <span className="view-only-tag usa-tag">View Only</span>}
                  </td>
                ))}
                {more > 0 && (
                  <td className="card-toggle">
                    <button type="button" className="link-button" aria-expanded={open}
                      onClick={(e) => { e.stopPropagation(); setExpanded((s) => { const n = new Set(s); if (n.has(r.ID)) n.delete(r.ID); else n.add(r.ID); return n; }); }}>
                      {open ? "Less" : `More (${more})`}
                    </button>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
    </div>
  );
}

// --- Column picker --------------------------------------------------------------

/** Every column a table can show: the computed ones and every field (the scorecard's criteria excepted). */
const pickable = (f: Field) => f.type !== "score" && !f.coreOnlyView; // the submitter's email stays off tables
export const ALL_COLUMNS = ["ID", ...COMPUTED_COLUMNS, ...FIELDS.filter(pickable).map((f) => f.name)];

/** A saved column list, minus anything no longer known (a renamed field), with ID and Title always there. */
export function knownColumns(saved: unknown, defaults: string[]): string[] {
  if (!Array.isArray(saved)) return defaults;
  const known = [...new Set(saved.filter((c): c is string => typeof c === "string" && ALL_COLUMNS.includes(c)))];
  if (!known.length) return defaults;
  for (const must of ["Title", "ID"]) if (defaults.includes(must) && !known.includes(must)) known.unshift(must);
  return known;
}

/** The "Columns" menu: the shown columns in order (drag the ⋮⋮ handle, or use ← → from the keyboard; untick to
 * hide), then every other column to add. ID and Title always show. */
export function ColumnPicker({ columns, setColumns, defaults, onReset, available = ALL_COLUMNS }: {
  columns: string[]; setColumns: (c: string[]) => void; defaults: string[]; onReset: () => void; available?: string[];
}) {
  const locked = ["ID", "Title"];
  const uid = useId();
  const [dragging, setDragging] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ col: string; after: boolean } | null>(null);
  const toggle = (c: string) => setColumns(columns.includes(c) ? columns.filter((x) => x !== c) : [...columns, c]);
  const move = (i: number, by: number) => {
    const next = [...columns];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    setColumns(next);
  };
  const label = (c: string) => COLUMN_LABELS[c] ?? c;
  const hidden = (cols: string[]) => cols.filter((c) => !columns.includes(c) && available.includes(c));
  const groups: [string, string[]][] = [
    ["Usual Columns", hidden(defaults)],
    ...SECTIONS.map((s): [string, string[]] => [s, hidden(FIELDS.filter((f) => f.section === s && pickable(f) && !defaults.includes(f.name)).map((f) => f.name))]),
    ["Other", hidden(COMPUTED_COLUMNS.filter((c) => !defaults.includes(c)))],
  ];
  return (
    <Popover label="Edit Columns" icon="tune" align="right">
      <div className="picker-cols">
        <div className="column-order">
          <div className="active-label">Shown Columns</div>
          <ol>
            {columns.map((c, i) => (
              <li key={c} data-column={c} draggable
                className={[dragging === c ? "dragging" : "", drop?.col === c ? (drop.after ? "drop-after" : "drop-before") : ""].join(" ").trim() || undefined}
                onDragStart={(e) => { setDragging(c); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", c); }}
                onDragOver={(e) => {
                  if (!dragging) return;
                  e.preventDefault();
                  const box = e.currentTarget.getBoundingClientRect();
                  const after = e.clientY > box.top + box.height / 2;
                  if (drop?.col !== c || drop.after !== after) setDrop({ col: c, after });
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragging && drop) setColumns(moveColumn(columns, dragging, drop.col, drop.after));
                  setDragging(null); setDrop(null);
                }}
                onDragEnd={() => { setDragging(null); setDrop(null); }}>
                <span className="grip" aria-hidden="true" title="Drag to reorder">⋮⋮</span>
                <span className="column-option usa-checkbox">
                  <input className="usa-checkbox__input" id={`${uid}-shown-${i}`} type="checkbox" checked disabled={locked.includes(c)}
                    onChange={() => toggle(c)} aria-label={locked.includes(c) ? `${label(c)} (always shown)` : `Hide ${label(c)}`} />
                  <label className="usa-checkbox__label" htmlFor={`${uid}-shown-${i}`}>{label(c)}</label>
                </span>
                <button type="button" className="icon-btn" disabled={i === 0} onClick={() => move(i, -1)}
                  aria-label={`Move ${label(c)} left`} title="Move left">←</button>
                <button type="button" className="icon-btn" disabled={i === columns.length - 1} onClick={() => move(i, 1)}
                  aria-label={`Move ${label(c)} right`} title="Move right">→</button>
              </li>
            ))}
          </ol>
        </div>
        <div className="column-picker">
          <div className="active-label">Add a Column</div>
          {groups.filter(([, cols]) => cols.length).map(([title, cols]) => (
            <div key={title} className="column-group">
              <div className="group-label">{title}</div>
              {cols.map((c) => (
                <span key={c} className="column-option usa-checkbox">
                  <input className="usa-checkbox__input" id={`${uid}-add-${c.replace(/\W+/g, "-")}`} type="checkbox" checked={false} onChange={() => toggle(c)} />
                  <label className="usa-checkbox__label" htmlFor={`${uid}-add-${c.replace(/\W+/g, "-")}`}>{label(c)}</label>
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="column-actions">
        <span className="caption">{columns.length} shown</span>
        <button className="btn-tertiary usa-button usa-button--unstyled" onClick={onReset}>Reset to Default</button>
      </div>
    </Popover>
  );
}

/** "1–50 of 1,234" with Previous / Next under a table. */
export function Pager({ page, pageSize, total, setPage, note }: {
  page: number; pageSize: number; total: number; setPage: (page: number) => void; note?: string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const first = total ? page * pageSize + 1 : 0;
  const last = Math.min(total, (page + 1) * pageSize);
  return (
    <div className="pager">
      <span className="caption">
        {first.toLocaleString()}–{last.toLocaleString()} of {total.toLocaleString()}{note && ` · ${note}`}
      </span>
      {pages > 1 && (
        <>
          <button className="btn usa-button usa-button--outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
          <span className="caption">Page {page + 1} of {pages.toLocaleString()}</span>
          <button className="btn usa-button usa-button--outline" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</button>
        </>
      )}
    </div>
  );
}

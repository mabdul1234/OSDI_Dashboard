// The toolbar above a table: Quick search, filter buttons (each a popover of pills), More Filters, Edit Filters, and
// the Active Filters chips. Also the generic Popover and Pills used elsewhere.
import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { SFAS, STATUSES, TONES } from "../config";
import { toneOf, dashed } from "../logic";
import { inertWhile, usePresence } from "../motion";
import { Icon } from "./basics";

/** A value that follows `value` once it has stopped changing for `ms` (so typing doesn't query per key). */
export function useDebounced<T>(value: T, ms = 250): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

// --- Filters ------------------------------------------------------------------

export function Popover({ label, children, icon = "filter", align = "left", className = "" }: {
  label: string; children: ReactNode | ((close: () => void) => ReactNode); icon?: string; align?: "left" | "right"; className?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  // The panel grows from its trigger and, on closing, stays a moment to fade (motion.css, .popover-panel)
  const presence = usePresence<HTMLDivElement>(open);
  const panel = presence.ref;
  const [shift, setShift] = useState(0);
  // Keep the panel on screen: nudge it sideways if it would spill past either edge
  useLayoutEffect(() => {
    if (!open || !panel.current) { setShift(0); return; }
    const box = panel.current.getBoundingClientRect();
    const left = box.left - shift;
    const right = box.right - shift;
    const edge = 8;
    setShift(left < edge ? edge - left : right > window.innerWidth - edge ? Math.max(edge - left, window.innerWidth - edge - right) : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <div className={"popover" + (className ? " " + className : "")} ref={ref}
      onKeyDown={(e) => { if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); trigger.current?.focus(); } }}>
      <button type="button" ref={trigger} className="btn usa-button usa-button--outline" onClick={() => setOpen(!open)} aria-expanded={open}>
        <Icon name={icon} /> {label} <Icon name="chevron" size={16} />
      </button>
      {presence.mounted && (
        <div ref={panel} className={"popover-panel" + (align === "right" ? " right" : "")} data-state={presence.state}
          {...inertWhile(presence.closing)} style={shift ? { translate: `${shift}px 0` } : undefined}>
          {typeof children === "function" ? children(() => setOpen(false)) : children}
        </div>
      )}
    </div>
  );
}

/** Colors for pills and chips: SFAs and statuses have their own tone, the rest are blue. */
function pillTone(field: string, value: string) {
  return (field === "SFA" && SFAS.includes(value)) || (field === "Status" && STATUSES.includes(value))
    ? toneOf(field, value) : TONES.blue;
}

export function Pills({ field, options, picked, onChange, disabled = false }: {
  field: string; options: string[]; picked: string[]; onChange: (v: string[]) => void; disabled?: boolean;
}) {
  return (
    <ul className="pills usa-button-group">
      {options.map((o) => {
        const on = picked.includes(o);
        const tone = pillTone(field, o);
        return (
          <li key={o} className="usa-button-group__item">
            <button type="button" className={"pill" + (on ? " on" : "")} aria-pressed={on} disabled={disabled}
              style={{ "--t-solid": tone.solid, "--t-tint": tone.tint, "--t-ink": tone.ink } as React.CSSProperties}
              onClick={() => onChange(on ? picked.filter((p) => p !== o) : [...picked, o])}>
              {dashed(o)}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export interface FilterState { picked: Record<string, string[]>; search: string }
export const emptyFilters: FilterState = { picked: {}, search: "" };

const FILTER_LABELS: Record<string, string> = { "Sponsor Area / Target": "Sponsor Area", "Next step": "Next Step" };

/** Filter buttons above a table, each opening a set of bubbles to pick from, plus the active-filter bar. `more`:
 * filters behind "More Filters (n)", a second row of the same buttons (it opens by itself while one is in use).
 * `end`: what sits at the row's right end (Edit Columns, New Item). */
export function FilterBar({ filters: defaultMain, more: defaultMore = [], state, setState, extra, end, note, layout, setLayout }: {
  filters: [string, string[]][]; more?: [string, string[]][]; state: FilterState; setState: (s: FilterState) => void;
  extra?: ReactNode; end?: ReactNode; note?: ReactNode;
  layout?: string[] | null;                         // the filters this person keeps in the toolbar (null = the default split)
  setLayout?: (fields: string[] | null) => void;    // given: an "Edit Filters" menu lets them choose
}) {
  // Every filter the page offers; the person's own choice decides which sit in the toolbar and which under More Filters
  const every = [...defaultMain, ...defaultMore];
  const filters = layout ? every.filter(([f]) => layout.includes(f)) : defaultMain;
  const more = layout ? every.filter(([f]) => !layout.includes(f)) : defaultMore;
  const mainNames = filters.map(([f]) => f);
  const toggleMain = (field: string) => setLayout?.(every.map(([f]) => f)
    .filter((f) => (f === field ? !mainNames.includes(f) : mainNames.includes(f))));
  const setPicked = (field: string, values: string[]) => setState({ ...state, picked: { ...state.picked, [field]: values } });
  const known = new Set([...filters, ...more].map(([f]) => f));
  const active = Object.entries(state.picked).filter(([f]) => known.has(f)).flatMap(([f, vs]) => vs.map((v) => [f, v] as const));
  const inMore = active.filter(([f]) => more.some(([m]) => m === f)).length;
  // Phones: the filter buttons fold behind one "Filters" button (search stays in view)
  const [shown, setShown] = useState(false);
  const [moreChoice, setMoreChoice] = useState<boolean | null>(null);
  const moreOpen = moreChoice ?? inMore > 0;
  const bar = useRef<HTMLDivElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  // After a chip goes, focus moves to the next chip, else Clear filters, else the search box (once the chips redraw)
  const refocus = useRef<{ at: number; count: number } | null>(null);
  useEffect(() => {
    const r = refocus.current;
    if (!r) return;
    const chips = bar.current ? [...bar.current.querySelectorAll<HTMLElement>(".chip")] : [];
    if (chips.length === r.count) return;
    refocus.current = null;
    (chips[r.at] ?? bar.current?.querySelector<HTMLElement>(".clear-filters") ?? searchBox.current)?.focus();
  });
  const chipCount = active.length + (state.search.trim() ? 1 : 0);
  const removed = (at: number) => { refocus.current = { at, count: chipCount }; };
  const clear = () => {
    setState({ search: "", picked: Object.fromEntries(Object.entries(state.picked).filter(([f]) => !known.has(f))) });
    requestAnimationFrame(() => searchBox.current?.focus());
  };
  const buttons = (list: [string, string[]][]) => list.map(([field, options]) => (
    <Popover key={field} label={FILTER_LABELS[field] ?? field}>
      <Pills field={field} options={options} picked={state.picked[field] ?? []} onChange={(v) => setPicked(field, v)} />
    </Popover>
  ));
  return (
    <>
      <div className={"filter-row" + (shown ? " shown" : "") + (end ? " has-end" : "")}>
        <button type="button" className="btn usa-button usa-button--outline filters-toggle" aria-expanded={shown} onClick={() => setShown(!shown)}>
          <Icon name="filter" /> Filters{active.length ? ` (${active.length})` : ""} <Icon name="chevron" size={16} />
        </button>
        <input ref={searchBox} className="search usa-input" type="search" aria-label="Quick search" placeholder="Quick search"
          value={state.search} onChange={(e) => setState({ ...state, search: e.target.value })} />
        {buttons(filters)}
        {more.length > 0 && (
          <button type="button" className="btn usa-button usa-button--outline more-filters" aria-expanded={moreOpen}
            aria-controls="more-filters-row" onClick={() => setMoreChoice(!moreOpen)}>
            More Filters{inMore ? ` (${inMore})` : ""} <Icon name="chevron" size={16} />
          </button>
        )}
        {setLayout && (
          <Popover label="Edit Filters" icon="filter" align="right" className="edit-filters">
            <div className="filter-layout">
              <div className="active-label">Show in Toolbar</div>
              {every.map(([f]) => (
                <span key={f} className="column-option usa-checkbox">
                  <input className="usa-checkbox__input" id={`filter-main-${f.replace(/\W+/g, "-")}`} type="checkbox"
                    checked={mainNames.includes(f)} onChange={() => toggleMain(f)} />
                  <label className="usa-checkbox__label" htmlFor={`filter-main-${f.replace(/\W+/g, "-")}`}>{FILTER_LABELS[f] ?? f}</label>
                </span>
              ))}
              <div className="column-actions">
                <button type="button" className="btn-tertiary usa-button usa-button--unstyled" onClick={() => setLayout(null)}>Reset to Default</button>
              </div>
            </div>
          </Popover>
        )}
        {extra}
        {end && <div className="toolbar-end">{end}</div>}
      </div>
      {more.length > 0 && (
        <div id="more-filters-row" className={"filter-row more-row" + (moreOpen ? " open" : "") + (shown ? " shown" : "")}>
          {buttons(more)}
        </div>
      )}
      {note && <p className="caption filter-note">{note}</p>}
      {(active.length > 0 || state.search.trim()) && (
        <div className="active-bar" ref={bar}>
          <span className="active-label">Active Filters</span>
          {active.map(([field, value], i) => {
            const tone = pillTone(field, value);
            const colored = field === "SFA" || field === "Status";
            return (
              <button type="button" key={field + value} className="chip" aria-label={`Remove filter ${field}: ${value}`}
                style={colored ? { background: tone.tint, borderColor: tone.solid, color: tone.ink } : undefined}
                onClick={() => { removed(i); setPicked(field, (state.picked[field] ?? []).filter((v) => v !== value)); }}>
                {field}: {value} <Icon name="close" size={14} />
              </button>
            );
          })}
          {state.search.trim() && (
            <button type="button" className="chip" aria-label={`Remove filter Search: ${state.search.trim()}`}
              onClick={() => { removed(active.length); setState({ ...state, search: "" }); }}>
              Search: {state.search.trim()} <Icon name="close" size={14} />
            </button>
          )}
          <button type="button" className="btn-tertiary usa-button usa-button--unstyled clear-filters" onClick={clear}>Clear Filters</button>
        </div>
      )}
    </>
  );
}

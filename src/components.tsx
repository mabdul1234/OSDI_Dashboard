// SCREEN HELPERS - small building blocks the pages share.
import { ReactNode, createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  COLUMN_LABELS, COMPUTED_COLUMNS, FIELDS, Field, PENDING_INTAKE, PENDING_LABEL, SECTIONS, SFAS, STATUSES, TONES, LOGO_ALT, LOGO_FILE,
} from "./config";
import {
  FormValue, Lists, Proposal, Value, asList, canEditField, defaultLists, editableGroup, fieldDef, fieldsIn,
  formatDate, formatMoney, isDateField, isFinished, maturityOf, optionsFor, rawValue, safeUrl, scoreLabel, scoreTone, showValue,
  statusLabel, strategicScore, toneOf, dashed } from "./logic";
import { Sort, isSortable } from "./store";
import { inertWhile, usePresence } from "./motion";

// --- Icons (Material Symbols outlines, inlined so nothing extra loads) --------
const ICON_PATHS: Record<string, string> = {
  dashboard: "M520-600v-240h320v240H520ZM120-440v-400h320v400H120Zm400 320v-400h320v400H520Zm-400 0v-240h320v240H120Zm80-400h160v-240H200v240Zm400 320h160v-240H600v240Zm0-480h160v-80H600v80ZM200-200h160v-80H200v80Zm160-320Zm240-160Zm0 240ZM360-280Z",
  list: "M280-600v-80h560v80H280Zm0 160v-80h560v80H280Zm0 160v-80h560v80H280ZM160-600q-17 0-28.5-11.5T120-640q0-17 11.5-28.5T160-680q17 0 28.5 11.5T200-640q0 17-11.5 28.5T160-600Zm0 160q-17 0-28.5-11.5T120-480q0-17 11.5-28.5T160-520q17 0 28.5 11.5T200-480q0 17-11.5 28.5T160-440Zm0 160q-17 0-28.5-11.5T120-320q0-17 11.5-28.5T160-360q17 0 28.5 11.5T200-320q0 17-11.5 28.5T160-280Z",
  archive: "M200-80q-33 0-56.5-23.5T120-160v-451q-18-11-29-28.5T80-680v-120q0-33 23.5-56.5T160-880h640q33 0 56.5 23.5T880-800v120q0 23-11 40.5T840-611v451q0 33-23.5 56.5T760-80H200Zm0-520v440h560v-440H200Zm-40-80h640v-120H160v120Zm200 280h240v-80H360v80Zm120 20Z",
  lightbulb: "M480-80q-33 0-56.5-23.5T400-160h160q0 33-23.5 56.5T480-80ZM320-200v-80h320v80H320Zm10-120q-69-41-109.5-110T180-580q0-125 87.5-212.5T480-880q125 0 212.5 87.5T780-580q0 81-40.5 150T630-320H330Zm24-80h252q45-32 69.5-79T700-580q0-92-64-156t-156-64q-92 0-156 64t-64 156q0 54 24.5 101t69.5 79Zm126 0Z",
  lock: "M240-80q-33 0-56.5-23.5T160-160v-400q0-33 23.5-56.5T240-640h40v-80q0-83 58.5-141.5T480-920q83 0 141.5 58.5T680-720v80h40q33 0 56.5 23.5T800-560v400q0 33-23.5 56.5T720-80H240Zm0-80h480v-400H240v400Zm240-120q33 0 56.5-23.5T560-360q0-33-23.5-56.5T480-440q-33 0-56.5 23.5T400-360q0 33 23.5 56.5T480-280ZM360-640h240v-80q0-50-35-85t-85-35q-50 0-85 35t-35 85v80Z",
  description: "M320-240h320v-80H320v80Zm0-160h320v-80H320v80ZM240-80q-33 0-56.5-23.5T160-160v-640q0-33 23.5-56.5T240-880h320l240 240v480q0 33-23.5 56.5T720-80H240Zm280-520v-200H240v640h480v-440H520ZM240-800v200-200 640-640Z",
  filter: "M400-240v-80h160v80H400ZM240-440v-80h480v80H240ZM120-640v-80h720v80H120Z",
  close: "m256-200-56-56 224-224-224-224 56-56 224 224 224-224 56 56-224 224 224 224-56 56-224-224-224 224Z",
  restart: "M440-122q-121-15-200.5-105.5T160-440q0-66 26-126.5T260-672l57 57q-38 34-57.5 79T240-440q0 88 56 155.5T440-202v80Zm80 0v-80q87-16 143.5-83T720-440q0-100-70-170t-170-70h-3l44 44-56 56-140-140 140-140 56 56-44 44h3q134 0 227 93t93 227q0 121-79.5 211.5T520-122Z",
  add: "M440-440H200v-80h240v-240h80v240h240v80H520v240h-80v-240Z",
  chevron: "M480-345 240-585l56-56 184 184 184-184 56 56-240 240Z",
  settings: "m370-80-16-128q-13-5-24.5-12T307-235l-119 50L78-375l103-78q-1-7-1-13.5v-27q0-6.5 1-13.5L78-585l110-190 119 50q11-8 23-15t24-12l16-128h220l16 128q13 5 24.5 12t22.5 15l119-50 110 190-103 78q1 7 1 13.5v27q0 6.5-2 13.5l103 78-110 190-118-50q-11 8-23 15t-24 12L590-80H370Zm70-80h79l14-106q31-8 57.5-23.5T639-327l99 41 39-68-86-65q5-14 7-29.5t2-31.5q0-16-2-31.5t-7-29.5l86-65-39-68-99 42q-22-23-48.5-38.5T533-694l-13-106h-79l-14 106q-31 8-57.5 23.5T321-633l-99-41-39 68 86 64q-5 15-7 30t-2 32q0 16 2 31t7 30l-86 65 39 68 99-42q22 23 48.5 38.5T427-266l13 106Zm42-180q58 0 99-41t41-99q0-58-41-99t-99-41q-59 0-99.5 41T342-480q0 58 40.5 99t99.5 41Zm-2-140Z",
  warning: "m40-120 440-760 440 760H40Zm138-80h604L480-720 178-200Zm302-40q17 0 28.5-11.5T520-280q0-17-11.5-28.5T480-320q-17 0-28.5 11.5T440-280q0 17 11.5 28.5T480-240Zm-40-120h80v-200h-80v200Zm40-100Z",
  error: "M480-280q17 0 28.5-11.5T520-320q0-17-11.5-28.5T480-360q-17 0-28.5 11.5T440-320q0 17 11.5 28.5T480-280Zm-40-160h80v-240h-80v240Zm40 360q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm0-320Z",
  qr: "M120-520v-320h320v320H120Zm80-80h160v-160H200v160Zm-80 480v-320h320v320H120Zm80-80h160v-160H200v160Zm320-320v-320h320v320H520Zm80-80h160v-160H600v160Zm160 480v-80h80v80h-80ZM520-360v-80h80v80h-80Zm80 80v-80h80v80h-80Zm-80 80v-80h80v80h-80Zm80 80v-80h80v80h-80Zm80-80v-80h80v80h-80Zm0-160v-80h80v80h-80Zm80 80v-80h80v80h-80Z",
  check: "M382-240 154-468l57-57 171 171 367-367 57 57-424 424Z",
  inbox: "M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h560q33 0 56.5 23.5T840-760v560q0 33-23.5 56.5T760-120H200Zm0-80h560v-120H640q-30 38-71.5 59T480-240q-47 0-88.5-21T320-320H200v120Zm280-120q38 0 69-22t43-58h168v-360H200v360h168q12 36 43 58t69 22ZM200-200h560-560Z",
  flow: "M600-120v-120H440v-400h-80v120H80v-320h280v120h240v-120h280v320H600v-120h-80v320h80v-120h280v320H600ZM160-600h120v-160H160v160Zm520 400h120v-160H680v160Zm0-400h120v-160H680v160Z",
  tune: "M440-120v-240h80v80h320v80H520v80h-80Zm-320-80v-80h240v80H120Zm160-160v-80H120v-80h160v-80h80v240h-80Zm160-80v-80h400v80H440Zm160-160v-240h80v80h160v80H680v80h-80Zm-480-80v-80h400v80H120Z",
  up: "M440-160v-487L216-423l-56-57 320-320 320 320-56 57-224-224v487h-80Z",
  down: "M440-800v487L216-537l-56 57 320 320 320-320-56-57-224 224v-487h-80Z",
  back: "m313-440 224 224-57 56-320-320 320-320 57 56-224 224h487v80H313Z",
  open: "M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h280v80H200v560h560v-280h80v280q0 33-23.5 56.5T760-120H200Zm188-212-56-56 372-372H560v-80h280v280h-80v-144L388-332Z",
  science: "M200-120q-51 0-72.5-45.5T138-250l222-270v-240h-40q-17 0-28.5-11.5T280-800q0-17 11.5-28.5T320-840h320q17 0 28.5 11.5T680-800q0 17-11.5 28.5T640-760h-40v240l222 270q32 39 10.5 84.5T760-120H200Zm0-80h560L520-492v-268h-80v268L200-200Zm280-280Z",
  edit: "M200-200h57l391-391-57-57-391 391v57Zm-80 80v-170l528-527q12-11 26.5-17t30.5-6q16 0 31 6t26 18l55 56q12 11 17.5 26t5.5 30q0 16-5.5 30.5T817-647L290-120H120Zm640-584-56-56 56 56Zm-141 85-28-29 57 57-29-28Z",
};

export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 -960 960 960" aria-hidden="true">
      <path d={ICON_PATHS[name]} fill="currentColor" />
    </svg>
  );
}

/** A save button's label with its feedback: at rest the label itself (unchanged), "Saving…" while the request runs,
 * then a check and "Saved" for a moment. The resting label still sets the width, so the button never jumps. */
export function SaveLabel({ phase, children }: { phase: "idle" | "saving" | "saved"; children: ReactNode }) {
  return (
    <span className="save-label" data-phase={phase}>
      <span className="save-rest">{children}</span>
      {phase !== "idle" && (
        <span className="save-state">{phase === "saving" ? "Saving…" : <><Icon name="check" size={16} /> Saved</>}</span>
      )}
    </span>
  );
}

/** The editable dropdown lists, shared with every form (the app loads them once). */
export const ListsContext = createContext<Lists>(defaultLists());
export const useListOptions = () => useContext(ListsContext);

/** For per-SFA fields (SFA Priority): which SFAs the proposal has, and which of them this person may set. */
export const SfaRankContext = createContext<{ sfas: string[]; canEditSfa: (sfa: string) => boolean }>({
  sfas: [], canEditSfa: () => false,
});

/** Fields a form's last error is about (it names them), and that error's id: their inputs get aria-invalid and
 * aria-describedby pointing at it. */
export const InvalidContext = createContext<{ names: string[]; describedBy?: string }>({ names: [] });
/** Field help (the small text under an input) shows only on the submission forms; the work item page leaves it out */
export const HelpContext = createContext(false);

/** proposal-page-layout, version B: read-only fields with no value are left out (the Workflow still has them all). */
export const HideEmptyContext = createContext(false);
const isEmptyValue = (v: Value | undefined) => v === null || v === undefined || (typeof v === "string" && !v.trim())
  || (Array.isArray(v) && !v.length);

/** Where a proposal's own page lives. */
export const proposalHref = (id: number) => `#/p/${id}`;

/** The logo before the app's title (LOGO_FILE in config.ts). It hides itself while the file isn't there. */
export function Logo() {
  const [missing, setMissing] = useState(!LOGO_FILE);
  if (missing) return null;
  return <img src={LOGO_FILE} alt={LOGO_ALT} className="top-logo" onError={() => setMissing(true)} />;
}

// --- Bubbles ------------------------------------------------------------------

/** One rounded, colored bubble (SFA, Status, Work Type). */
export function Bubble({ field, value }: { field: string; value: Value | undefined }) {
  const tone = toneOf(field, value);
  return (
    <span className="bubble usa-tag" style={{ background: tone.tint, color: tone.ink, borderColor: tone.solid }}>
      {field === "Status" ? statusLabel(value) : String(value)}
    </span>
  );
}

/** The strategic score as a colored chip: green (4-5), yellow (3-4), red (under 3), grey (not scored). */
export function ScoreChip({ proposal, long = false }: { proposal: Proposal; long?: boolean }) {
  const { score, scored } = strategicScore(proposal);
  const tone = scoreTone(score);
  return (
    <span className="score-chip usa-tag" style={{ background: tone.tint, color: tone.ink, borderColor: tone.solid }}>
      <i style={{ background: tone.solid }} />
      {score === null ? (long ? "Not scored yet" : "—") : score.toFixed(1)}
      {long && score !== null && <> · {scoreLabel(score)}{scored < 9 && ` (${scored}/9 scored)`}</>}
    </span>
  );
}

const BUBBLE_FIELDS = ["SFA", "Status", "Work Type", "Suggested SFA"];

/** Label over value for the read-only views. Lists show as bubbles, links are clickable. */
export function FieldView({ name, value, wide = false, extra }: {
  name: string; value: Value | undefined; wide?: boolean; extra?: ReactNode;
}) {
  const hideEmpty = useContext(HideEmptyContext);
  const field = fieldDef(name);
  if (hideEmpty && isEmptyValue(value)) return null;
  const list = asList(value);
  let shown: ReactNode = showValue(name, value);
  if (list.length && (field?.type === "multi" || BUBBLE_FIELDS.includes(name))) {
    shown = list.map((v) => <Bubble key={v} field={name} value={v} />);
  } else if (field?.type === "url" && value) {
    // Only http(s) links are clickable; anything else (like javascript:) shows as plain text
    const href = safeUrl(value);
    shown = href ? <a href={href} target="_blank" rel="noopener noreferrer" className="link">{String(value)} <Icon name="open" size={14} /></a> : String(value);
  } else if (field?.type === "email" && value) {
    shown = <a href={`mailto:${String(value)}`} className="link">{String(value)}</a>;
  }
  return (
    <div className={wide ? "field-view wide" : "field-view"}>
      <div className="f-label">{name}</div>
      <div className="f-value">{shown}</div>
      {extra && <div className="f-extra">{extra}</div>}
    </div>
  );
}

/** The in-page confirm for the three things that can't be undone with one press (rejecting at a decision, denying at
 * intake, recording an Outcome). It opens under the button that asked, styled as a popover, with focus on Cancel;
 * Escape or Cancel closes it and puts focus back on that button. */
export function InlineConfirm({ title, children, confirmLabel, danger = false, busy = false, onConfirm, onCancel, returnTo }: {
  title: ReactNode; children?: ReactNode; confirmLabel: ReactNode; danger?: boolean; busy?: boolean;
  onConfirm: () => void; onCancel: () => void; returnTo?: React.RefObject<HTMLElement>;
}) {
  const id = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const cancelButton = cancelRef.current;
    if (!cancelButton) return;
    cancelButton.focus({ preventScroll: true });
    // it opens under the button that asked, which may be near the bottom of the window: bring the whole panel into view
    cancelButton.closest(".inline-confirm")?.scrollIntoView({ block: "nearest" });
  }, []);
  const cancel = () => {
    onCancel();
    const back = returnTo?.current;
    if (back) requestAnimationFrame(() => back.focus());
  };
  return (
    <div className="inline-confirm" role="alertdialog" aria-labelledby={`${id}-t`} aria-describedby={children ? `${id}-d` : undefined}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); cancel(); } }}>
      <p className="confirm-title" id={`${id}-t`}>{title}</p>
      {children && <p className="confirm-text" id={`${id}-d`}>{children}</p>}
      <div className="confirm-actions">
        <button type="button" className={danger ? "btn danger usa-button usa-button--outline" : "btn primary usa-button"} disabled={busy} onClick={onConfirm}>
          <SaveLabel phase={busy ? "saving" : "idle"}>{confirmLabel}</SaveLabel>
        </button>
        <button type="button" ref={cancelRef} className="btn usa-button usa-button--outline" onClick={cancel}>Cancel</button>
      </div>
    </div>
  );
}

/** Read-only view of some fields: short ones in a grid, long ones full width. `action` adds something on a field's
 * label row (like the "Stage N ›" link to where it's edited). */
export function ShowFields({ fields, record, action }: { fields: Field[]; record: Proposal; action?: (f: Field) => ReactNode }) {
  return (
    <div className="field-grid">
      {fields.map((f) => <FieldView key={f.name} name={f.name} value={record[f.name]} wide={f.type === "long" || f.name === "Title"} extra={action?.(f)} />)}
    </div>
  );
}

// --- Inputs -------------------------------------------------------------------

export type FormValues = Record<string, FormValue>;

export function initialValues(fields: Field[], record?: Proposal): FormValues {
  return Object.fromEntries(fields.map((f) => [f.name, rawValue(f, record?.[f.name])]));
}

const MAX_LENGTH: Record<string, number> = { text: 200, long: 4000, url: 500 };

/** Pick any number of options: bubbles for short lists, a searchable picker for long ones (like employees). */
export function MultiPicker({ field, options, value, onChange, locked }: {
  field: string; options: string[]; value: string[]; onChange: (v: string[]) => void; locked?: boolean;
}) {
  const [query, setQuery] = useState("");
  const all = [...options, ...value.filter((v) => !options.includes(v))];
  if (all.length <= 12) return <Pills field={field} options={all} picked={value} onChange={onChange} disabled={locked} />;
  const matches = query.trim()
    ? all.filter((o) => !value.includes(o) && o.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 8) : [];
  return (
    <div className="multi-picker">
      <div className="chips">
        {value.map((v) => (
          <button type="button" key={v} className="chip" disabled={locked} onClick={() => onChange(value.filter((x) => x !== v))}>
            {v} {!locked && <Icon name="close" size={14} />}
          </button>
        ))}
        {!value.length && locked && <span className="empty">—</span>}
      </div>
      {!locked && (
        <div className="picker-search">
          <input className="usa-input" type="search" placeholder={`Type to add (${all.length} options)`} value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (matches[0]) { onChange([...value, matches[0]]); setQuery(""); } } }} />
          {matches.length > 0 && (
            <div className="picker-menu">
              {matches.map((m) => <button type="button" key={m} onClick={() => { onChange([...value, m]); setQuery(""); }}>{m}</button>)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** One input, chosen by the field's type. */
export function InputBox({ field, value, onChange, locked = false, label }: {
  field: Field; value: FormValue; onChange: (v: FormValue) => void; locked?: boolean; label?: string;
}) {
  const lists = useListOptions();
  const ranks = useContext(SfaRankContext);
  const invalid = useContext(InvalidContext);
  const showHelp = useContext(HelpContext);
  const labelId = useId();
  const text = (label ?? field.name) + (field.required && !locked ? " *" : "");
  const str = typeof value === "string" ? value : "";
  const bad = invalid.names.includes(field.name);
  // what every input here says about itself: required, and whether the form's error is about it
  const aria = {
    "aria-required": field.required && !locked ? true : undefined,
    "aria-invalid": bad ? true : undefined,
    "aria-describedby": bad ? invalid.describedBy : undefined,
  } as const;
  let input: ReactNode;
  if (field.type === "sfaRank") {
    // One box per SFA the proposal is tagged to; each manager can change only their own SFA's
    const per = typeof value === "object" && value !== null && !Array.isArray(value) ? value : {};
    return (
      <div className="input-box" data-field={field.name} role="group" aria-labelledby={labelId}>
        <span className="input-label" id={labelId}>{text}</span>
        <div className="sfa-ranks">
          {ranks.sfas.map((sfa) => (
            <label key={sfa} className="sfa-rank">
              <span>{sfa}</span>
              <input className="usa-input" type="number" min={1} step={1} inputMode="numeric" value={per[sfa] ?? ""}
                disabled={locked || !ranks.canEditSfa(sfa)} onChange={(e) => onChange({ ...per, [sfa]: e.target.value })} />
            </label>
          ))}
        </div>
        {showHelp && field.help && <span className="help">{field.help}</span>}
      </div>
    );
  }
  if (field.type === "choice" && field.allowOther) {
    // Pick from the list, or type a value that isn't in it
    const id = `options-${field.name.replace(/\W+/g, "-")}`;
    input = (
      <>
        <input className="usa-input" type="text" list={id} value={str} disabled={locked} maxLength={120} {...aria} onChange={(e) => onChange(e.target.value)} />
        <datalist id={id}>{optionsFor(field, lists).map((o) => <option key={o} value={o} />)}</datalist>
      </>
    );
    return (
      <label className="input-box" data-field={field.name}>
        <span className="input-label">{text}</span>
        {input}
        {showHelp && field.help && <span className="help">{field.help}</span>}
      </label>
    );
  }
  if (field.type === "multi") {
    return (
      <div className="input-box" data-field={field.name} role="group" aria-labelledby={labelId}
        aria-describedby={bad ? invalid.describedBy : undefined}>
        <span className="input-label" id={labelId}>{text}</span>
        <MultiPicker field={field.name} options={optionsFor(field, lists)} value={asList(value as Value)} onChange={onChange} locked={locked} />
        {showHelp && field.help && <span className="help">{field.help}</span>}
      </div>
    );
  } else if (field.type === "long") {
    input = <textarea className="usa-textarea" value={str} disabled={locked} rows={4} {...aria} maxLength={MAX_LENGTH.long} onChange={(e) => onChange(e.target.value)} />;
  } else if (field.type === "choice") {
    const options = [...optionsFor(field, lists)];
    if (str && !options.includes(str)) options.push(str);
    input = (
      <select value={str} disabled={locked} {...aria} onChange={(e) => onChange(e.target.value)} className={"usa-select" + (str ? "" : " placeholder")}>
        <option value="">Choose</option>
        {options.map((o) => <option key={o} value={o}>{dashed(o)}</option>)}
      </select>
    );
  } else if (field.type === "money" || field.type === "number") {
    input = <input className="usa-input" type="number" min={field.type === "money" ? 0 : 1} step={field.type === "money" ? 10000 : 1} value={str} disabled={locked} {...aria}
      onChange={(e) => onChange(e.target.value)} inputMode="numeric" />;
  } else if (field.type === "date") {
    input = <input className="usa-input" type="date" value={str.slice(0, 10)} disabled={locked} {...aria} onChange={(e) => onChange(e.target.value)} />;
  } else if (field.type === "url") {
    input = <input className="usa-input" type="url" value={str} disabled={locked} maxLength={MAX_LENGTH.url} placeholder="https://" {...aria}
      onChange={(e) => onChange(e.target.value)} />;
  } else if (field.type === "email") {
    input = <input className="usa-input" type="email" value={str} disabled={locked} maxLength={120} {...aria} onChange={(e) => onChange(e.target.value)} />;
  } else {
    input = <input className="usa-input" type="text" value={str} disabled={locked} maxLength={MAX_LENGTH.text} {...aria} onChange={(e) => onChange(e.target.value)} />;
  }
  return (
    <label className="input-box" data-field={field.name}>
      <span className="input-label">{text}</span>
      {input}
      {showHelp && field.help && <span className="help">{field.help}</span>}
    </label>
  );
}

/** Inputs for some fields, in order: short ones two per row, long ones and multi-choice full width.
 * `canEdit` decides field by field (some fields are for the core team only). */
export function FormInputs({ fields, values, setValues, canEdit = () => true, suggested, required }: {
  fields: Field[]; values: FormValues; setValues: (v: FormValues) => void; canEdit?: (f: Field) => boolean;
  suggested?: (f: Field) => boolean;   // shown as "(suggested)": nice to have, doesn't hold the stage up
  required?: (f: Field) => boolean;    // shown with * (for fields that are required only here, like Outcome Notes for "Other")
}) {
  const wide = (f: Field) => f.type === "long" || f.type === "multi" || f.name === "Title";   // titles run long
  return (
    <div className="grid2">
      {fields.map((f) => (
        <div key={f.name} className={wide(f) ? "span-all" : undefined}>
          <InputBox field={f} value={values[f.name] ?? ""} locked={!canEdit(f)}
            label={suggested?.(f) ? f.name : required?.(f) && !f.required ? `${f.name} *` : undefined}
            onChange={(v) => setValues({ ...values, [f.name]: v })} />
        </div>
      ))}
    </div>
  );
}

/** The proposal fields of the intake form, in sections; TRL or CML appear once the work type calls for one. */
export function IntakeFields({ values, setValues }: { values: FormValues; setValues: (v: FormValues) => void }) {
  return (
    <HelpContext.Provider value={true}>
      {["Overview", "Scope and Budget"].map((section) => (
        <fieldset key={section} className="form-section">
          <legend>{section}</legend>
          <FormInputs fields={fieldsIn("proposal", section, values)} values={values} setValues={setValues} />
        </fieldset>
      ))}
    </HelpContext.Provider>
  );
}

/** Which fields a person may change on a proposal, as a test for FormInputs. */
export function editTest(person: string, proposal: Proposal, access: Parameters<typeof editableGroup>[2]) {
  if (isFinished(proposal)) return () => false;   // finished: reopen it first
  const group = editableGroup(person, proposal, access);
  return (f: Field) => canEditField(person, f, group, proposal);
}

const ALERT_TYPES = { ok: "success", error: "error", info: "info", warn: "warning" } as const;

/** A USWDS alert (slim). The icon and the tinted box carry the type; the words carry the message. */
export function Message({ kind, children, className = "" }: {
  kind: "ok" | "error" | "info" | "warn"; children: ReactNode; className?: string;
}) {
  return (
    <div className={`msg msg-${kind} usa-alert usa-alert--${ALERT_TYPES[kind]} usa-alert--slim ${className}`.trim()}
      role={kind === "error" ? "alert" : undefined}>
      <div className="usa-alert__body"><div className="usa-alert__text">{children}</div></div>
    </div>
  );
}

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
 * database: a header click asks for a new order (up, down, then back to the default).
 * With `onReorder`, headers can be dragged left or right (a line shows where it will land); with `onResize`, a
 * column's right edge can be dragged to change its width. */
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

/** Filter buttons above a table, each opening a set of bubbles to pick from, plus the active-filter bar.
 * `more`: filters behind "More filters (n)", a second row of the same buttons (it opens by itself while one is in use).
 * `end`: what sits at the row's right end (Columns, Views, a primary action). Saved values for fields not offered here
 * (another segment's filters) stay as they are: no chip, and Clear filters leaves them. */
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

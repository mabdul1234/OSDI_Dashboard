// Fields: read-only field boxes (FieldView, ShowFields) and the inputs that edit them (InputBox, FormInputs,
// MultiPicker, IntakeFields). Which input a field gets comes from its type in config.ts FIELDS.
import { ReactNode, useContext, useId, useState } from "react";
import { Field } from "../config";
import {
  FormValue, Proposal, Value, asList, canEditField, editableGroup, fieldDef, fieldsIn, isFinished, optionsFor,
  rawValue, safeUrl, showValue, dashed,
} from "../logic";
import { Bubble, HelpContext, HideEmptyContext, Icon, InvalidContext, SfaRankContext, useListOptions } from "./basics";
import { Pills } from "./filters";

const isEmptyValue = (v: Value | undefined) => v === null || v === undefined || (typeof v === "string" && !v.trim())
  || (Array.isArray(v) && !v.length);
export const BUBBLE_FIELDS = ["SFA", "Status", "Work Type", "Suggested SFA"];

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

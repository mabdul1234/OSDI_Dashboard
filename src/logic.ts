// Permission rules, form checks and value formatting (SECTIONS 4-6 of the Python prototype).
import {
  ADMIN_PAGES, ARCHIVED_STATUSES, CLOSED_STATUSES, CORE_PAGES, CORE_TEAM, DEFAULT_LISTS, EVALUATOR_PAGES, FIELDS, Field, Group,
  INTAKE_PENDING, ListName, MONEY_FIELDS, PEOPLE, PENDING_INTAKE, PENDING_LABEL, PERMISSION_ADMINS,
  PROPOSER_PAGES, SCORE_CRITERIA, SFA_TONES, STATUS_TONES, TONES, Tone, URL_FIELDS, scoreField,
} from "./config";

/** A per-SFA value, like SFA Priority: {"HITS": 2, "ASSET": 5} */
export type PerSfa = Record<string, number>;
export type Value = string | number | string[] | PerSfa | null;
export const isPerSfa = (v: unknown): v is PerSfa => typeof v === "object" && v !== null && !Array.isArray(v);
export type Proposal = { ID: number } & Record<string, Value>;
export type Access = Record<string, string[]>; // each person's SFA list (the Permissions page edits these)
export type Lists = Record<ListName, string[]>; // the options people can pick from (active ones)
/** The Lists page's data: active options, plus deactivated ones (kept on old records, hidden from pickers). */
export interface ListsState { active: Lists; inactive: Partial<Lists> }

export function defaultAccess(): Access {
  const access: Access = {};
  for (const [name, info] of Object.entries(PEOPLE)) {
    if (typeof info.sees === "object") access[name] = [...info.sees.SFA];
  }
  return access;
}

export function defaultLists(): Lists {
  return structuredClone(DEFAULT_LISTS) as Lists;
}

/** Read the stored lists row, whatever shape it was saved in (older versions stored only the active lists). */
export function normalizeLists(stored: unknown): ListsState {
  const s = (stored ?? {}) as Partial<ListsState> & Partial<Lists>;
  const active = (s.active ?? (s.inactive === undefined ? s : {})) as Partial<Lists>;
  return { active: { ...defaultLists(), ...active }, inactive: { ...(s.inactive ?? {}) } };
}

/** A value as a list: multi-choice fields are stored as lists; older single values still read correctly. */
export function asList(value: Value | undefined): string[] {
  if (Array.isArray(value)) return value;
  return value === null || value === undefined || value === "" ? [] : [String(value)];
}

// --- Permission rules ---------------------------------------------------------

/** Which proposals someone sees, as limits the database can apply. null = no limit. */
export interface Visibility { sfas: string[] | null; workTypes: string[] | null; pi: string | null }
export const SEE_ALL: Visibility = { sfas: null, workTypes: null, pi: null };

/** undefined while the access rules this person depends on are still loading.
 * The core team sees every proposal (they set OSDI Priority and review anything); for the Chief Technologist and
 * Chief Architect their work types are only a default focus on the Tracker (see focusWorkTypes). */
export function visibilityFor(person: string, access: Access | undefined): Visibility | undefined {
  const rule = PEOPLE[person].sees;
  if (rule === "all" || isCoreTeam(person)) return SEE_ALL;
  if (rule === "own") return { sfas: null, workTypes: null, pi: person };
  if (!access) return undefined;
  // the live SFA list, as edited on the Permissions page
  return { sfas: access[person] ?? rule.SFA, workTypes: rule["Work Type"] ?? null, pi: null };
}

/** The work types a person focuses on by default ("My work types" on the Tracker), if they have some. */
export function focusWorkTypes(person: string): string[] | null {
  const rule = PEOPLE[person].sees;
  return typeof rule === "object" && rule["Work Type"] ? rule["Work Type"] : null;
}

export function matchesVisibility(proposal: Proposal, vis: Visibility): boolean {
  if (vis.sfas && !asList(proposal.SFA).some((s) => vis.sfas!.includes(s))) return false;
  if (vis.workTypes && !vis.workTypes.includes(String(proposal["Work Type"]))) return false;
  if (vis.pi !== null && proposal["Principal Investigator"] !== vis.pi) return false;
  return true;
}

export const isCoreTeam = (person: string) => CORE_TEAM.includes(person);
export const isProposer = (person: string) => PEOPLE[person].edits === "proposal";
export const isPending = (p: Proposal) => p["Intake Decision"] === INTAKE_PENDING || p.Status === PENDING_INTAKE;
/** Where a closed status lives: "the Idea bank" for Future Potential, otherwise "the Archive". */
export const closedHome = (status: string) => (status === "Future Potential" ? "the Idea bank" : "the Archive");
/** Closed (Future Potential, Rejected or Completed): the Archive (Future Potential also in the Idea bank) */
export const isArchived = (p: Proposal) => !isPending(p) && CLOSED_STATUSES.includes(String(p.Status));
export const isCompleted = (p: Proposal) => p.Status === "Completed";
/** Finished at stage 10: Completed, or Rejected because the Outcome was "Not selected". */
export const isFinished = (p: Proposal) => isCompleted(p) || (p.Status === "Rejected" && p.Outcome === "Not selected");
/** How a status reads on screen ("Pending Intake" shows as "Pending OSDI review"). */
export const statusLabel = (status: Value | undefined) => (status === PENDING_INTAKE ? PENDING_LABEL : String(status ?? ""));

/** Is this proposal in the person's scope: the ones they work on and can edit (an SFA manager: their SFAs'). */
export function canSee(person: string, proposal: Proposal, access: Access): boolean {
  if (isPending(proposal) && isCoreTeam(person)) return true; // the core team reviews everything in Intake
  return matchesVisibility(proposal, visibilityFor(person, access)!);
}

/** SFA managers can view other SFAs' proposals (the Tracker's "All SFAs" switch) but not edit them. */
export const canViewAllSfas = (person: string) => isEvaluator(person) && !isCoreTeam(person);

/** Who submitted it: "Submitted By", set once on submit (the app: the signed-in person; the public form: the typed
 * name). Older rows have none: their submitter was their PI. */
export const submitterOf = (proposal: Proposal) => String(proposal["Submitted By"] ?? proposal["Principal Investigator"] ?? "");
/** Did this person submit it, and is it still waiting in Intake? Whoever submitted it, proposer or staff, may edit what
 * they asked for until intake decides, whoever its PI is. */
export const isSubmitter = (person: string, proposal: Proposal) => isPending(proposal) && submitterOf(proposal) === person;

/** Can this person open the proposal at all? Their scope, their own Pending submission, plus, for SFA managers, any
 * proposal past Intake (view only). */
export function canView(person: string, proposal: Proposal, access: Access): boolean {
  return canSee(person, proposal, access) || isSubmitter(person, proposal) || (canViewAllSfas(person) && !isPending(proposal));
}

export function isEvaluator(person: string): boolean {
  return PEOPLE[person].edits === "evaluation";
}

/** Which group of fields this person may edit on this proposal, if any.
 * Whoever submitted it, proposer or staff, can edit its proposal fields only while it waits in Intake;
 * after that it's the record of what was asked. Staff in scope keep their own group (a Core Team member who submitted
 * it also gets the proposal fields: see canEditField). */
export function editableGroup(person: string, proposal: Proposal, access: Access): "proposal" | "evaluation" | null {
  const own = isSubmitter(person, proposal);
  if (isProposer(person)) return own && canSee(person, proposal, access) ? "proposal" : null;
  if (canSee(person, proposal, access)) return PEOPLE[person].edits;
  return own ? "proposal" : null;   // staff outside its scope: only what they submitted, while Pending
}

/** Can this person change this one field on this proposal? Some, like OSDI Priority, are for the core team only.
 * After intake, OSDI (SFA managers in scope and the core team) keeps some of the proposer's fields up to date
 * (`osdiMaintains`: TRL/CML, work type, capabilities…); the requested budget and dates stay locked for everyone. */
export function canEditField(person: string, field: Field, group: ReturnType<typeof editableGroup>, proposal: Proposal): boolean {
  if (field.coreOnly && !isCoreTeam(person)) return false;
  if (group === field.group) return true;
  if (group && field.group === "proposal" && isSubmitter(person, proposal)) return true;   // a staff submitter in scope
  return group === "evaluation" && !!field.osdiMaintains && !isPending(proposal);
}

/** The scale (TRL or CML) that doesn't apply to a new work type gets cleared, so stale values don't linger. */
export function maturityCleanup(workType: Value): Record<string, Value> {
  return Object.fromEntries(["TRL", "CML"].filter((n) => !appliesTo(fieldDef(n)!, { "Work Type": workType })).map((n) => [n, null]));
}

/** What a work type change does to who sees the proposal (the Chief Technologist's and Chief Architect's views):
 * "Changing Work Type will move it out of … and into …" before saving, "It moved out of … and into …" after. */
export function workTypeViewChange(from: Value, to: Value, done = false): string | null {
  if (from === to) return null;
  const changes = Object.entries(PEOPLE).flatMap(([name, info]) => {
    if (typeof info.sees !== "object" || !info.sees["Work Type"]) return [];
    const was = info.sees["Work Type"].includes(String(from)), now = info.sees["Work Type"].includes(String(to));
    return was === now ? [] : [`${now ? "into" : "out of"} the ${info.title}'s view (${name})`];
  });
  if (!changes.length) return null;
  // (The core team sees everything; this is about the "My work types" focus their Tracker starts on.)
  return `${done ? "It moved" : "Changing Work Type will move it"} ${changes.join(" and ")} ("My work types").`;
}

/** Can this person see this field at all? Proposers don't see OSDI's internal review data; some fields are core team only. */
export function canViewField(person: string, field: Field): boolean {
  if (field.coreOnlyView) return isCoreTeam(person);
  return !(field.internal && isProposer(person));
}

export function pagesFor(person: string): string[] {
  if (PERMISSION_ADMINS.includes(person)) return ADMIN_PAGES;
  if (isCoreTeam(person)) return CORE_PAGES;
  return isEvaluator(person) ? EVALUATOR_PAGES : PROPOSER_PAGES;
}

// --- Fields and form checks ---------------------------------------------------

export class FormError extends Error {}

export function fieldDef(name: string): Field | undefined {
  return FIELDS.find((f) => f.name === name);
}

/** The parts of a proposal (or a form's values) that decide which fields apply to it. */
export type FieldContext = Record<string, unknown>; // reads "Work Type" and "SFA"

/** Fields in a group (and optionally a section) that apply to this proposal: TRL/CML by work type, HITS-only fields. */
export function fieldsIn(group: Group | null, section?: string, record?: FieldContext): Field[] {
  return FIELDS.filter((f) => (!group || f.group === group) && (!section || f.section === section) && appliesTo(f, record));
}

export function appliesTo(field: Field, record: FieldContext | undefined): boolean {
  if (field.appliesTo && !field.appliesTo.includes(String(record?.["Work Type"] ?? ""))) return false;
  if (field.forSfa && !asList(record?.SFA as Value).includes(field.forSfa)) return false;
  return true;
}

/** "TRL 4", "CML 3" or "—": whichever maturity scale this work type uses. */
export function maturityOf(p: Proposal): string {
  for (const name of ["TRL", "CML"]) {
    if (appliesTo(fieldDef(name)!, p)) return p[name] ? `${name} ${p[name]}` : "—";
  }
  return "—";
}

export function optionsFor(field: Field, lists: Lists): string[] {
  return field.list ? lists[field.list] ?? [] : field.options ?? [];
}

/** What a form holds for one field: text for most, a list for multi-choice, text per SFA for per-SFA values. */
export type FormValue = string | string[] | Record<string, string>;

/** Forms keep values as text (or lists); this turns one into what we store. */
export function cleanValue(field: Field, raw: FormValue): Value {
  if (field.type === "multi") return asList(raw as Value);
  if (field.type === "sfaRank") {
    const entries = Object.entries(isPerSfaForm(raw) ? raw : {})
      .map(([sfa, v]) => [sfa, String(v ?? "").trim()] as const).filter(([, v]) => v !== "")
      .map(([sfa, v]) => [sfa, Number(v)] as const);
    return entries.length ? Object.fromEntries(entries) : null;
  }
  const value = String(raw ?? "").trim();
  if (!value) return null;
  if (field.type === "money" || field.type === "number" || field.type === "score") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return value;
}

/** What a form shows for a stored value. */
export function rawValue(field: Field, value: Value | undefined): FormValue {
  if (field.type === "multi") return asList(value);
  if (field.type === "sfaRank") return Object.fromEntries(Object.entries(isPerSfa(value) ? value : {}).map(([s, n]) => [s, String(n)]));
  return value === null || value === undefined ? "" : String(value);
}
const isPerSfaForm = (v: unknown): v is Record<string, string> => typeof v === "object" && v !== null && !Array.isArray(v);

const isEmpty = (v: Value | undefined) => v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0)
  || (isPerSfa(v) && Object.keys(v).length === 0);

/** One SFA's value of a per-SFA field (SFA Priority), or null. */
export const sfaValue = (v: Value | undefined, sfa: string): number | null =>
  isPerSfa(v) && typeof v[sfa] === "number" ? v[sfa] : null;

export function checkRequired(record: Record<string, Value>): void {
  const missing = FIELDS.filter((f) => f.required && isEmpty(record[f.name])).map((f) => f.name);
  if (record.Status === "Active" && isEmpty(record.SFA)) missing.push("SFA (pick at least one)");
  if (ARCHIVED_STATUSES.includes(String(record.Status)) && isEmpty(record["Archive Reason"])) {
    missing.push("Archive Reason (needed for Future Potential or Rejected)");
  }
  if (missing.length) throw new FormError("Please fill in: " + missing.join(", "));
  checkValues(record);
}

/** A link we're willing to make clickable: http or https only (never javascript: and the like). */
export function safeUrl(value: Value | undefined): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const isEmail = (v: string) => EMAIL.test(v.trim());

/** The value rules (the database checks the same ones): money not negative, end dates not before start dates,
 * priorities whole numbers from 1, links http(s) only, email addresses well formed. */
export function checkValues(record: Record<string, Value>): void {
  const problems: string[] = [];
  for (const name of MONEY_FIELDS) {
    const v = record[name];
    if (!isEmpty(v) && !(typeof v === "number" && Number.isFinite(v) && v >= 0)) problems.push(`${name} can't be negative.`);
  }
  for (const [start, end] of [["Requested Start", "Requested Delivery"], ["Planned Start", "Planned Delivery"]]) {
    if (!isEmpty(record[start]) && !isEmpty(record[end]) && String(record[end]) < String(record[start])) {
      problems.push(`${end} can't be before ${start}.`);
    }
  }
  const wholeFromOne = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n >= 1;
  const osdi = record["OSDI Priority"];
  if (!isEmpty(osdi) && !wholeFromOne(osdi)) problems.push("OSDI Priority must be a whole number, 1 or more.");
  const sfaPriority = record["SFA Priority"];
  if (!isEmpty(sfaPriority) && !(isPerSfa(sfaPriority) && Object.values(sfaPriority).every(wholeFromOne))) {
    problems.push("SFA Priority must be a whole number, 1 or more.");
  }
  for (const name of URL_FIELDS) {
    if (!isEmpty(record[name]) && !safeUrl(record[name])) problems.push(`${name} must be a link starting with http:// or https://.`);
  }
  if (!isEmpty(record["Submitter Email"]) && !isEmail(String(record["Submitter Email"]))) problems.push("Email doesn't look like an email address.");
  if (problems.length) throw new FormError(problems.join(" "));
}

// --- Budget and schedule ------------------------------------------------------

const num = (v: Value | undefined) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** OSDI's working budget, or the requested one while it hasn't been set (e.g. in Intake). */
export const workingOrRequested = (p: Proposal) => num(p["Working Budget"]) ?? num(p["Requested Budget"]);

export function isOverBudget(p: Proposal): boolean {
  const used = num(p["Budget Used to Date"]), working = num(p["Working Budget"]);
  return used !== null && working !== null && used > working;
}

/** "+$120,000 (+18%)", "−$5,000 (−2%)" or "no change" between two amounts; null if either is missing. */
export function moneyChange(from: Value | undefined, to: Value | undefined): string | null {
  const a = num(from), b = num(to);
  if (a === null || b === null) return null;
  if (a === b) return "no change";
  const sign = b > a ? "+" : "−";
  const pct = a ? ` (${sign}${Math.round((Math.abs(b - a) / a) * 100)}%)` : "";
  return `${sign}${formatMoney(Math.abs(b - a))}${pct}`;
}

/** "3 months later", "12 days earlier" or "on time" between two ISO dates; null if either is missing. */
export function dateChange(from: Value | undefined, to: Value | undefined): string | null {
  if (typeof from !== "string" || typeof to !== "string" || !from || !to) return null;
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
  if (!days) return "same date";
  const n = Math.abs(days), word = days > 0 ? "later" : "earlier";
  return n >= 60 ? `${Math.round(n / 30.4)} months ${word}` : `${n} day${n === 1 ? "" : "s"} ${word}`;
}

export const sameValue = (a: Value | undefined, b: Value | undefined) =>
  JSON.stringify(isEmpty(a) ? null : a) === JSON.stringify(isEmpty(b) ? null : b);

export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// --- Strategic score ----------------------------------------------------------

/** The average of the scorecard criteria filled in so far (1-5), and how many that is. */
export function strategicScore(p: Proposal): { score: number | null; scored: number } {
  const values = SCORE_CRITERIA.map((c) => Number(p[scoreField(c.key)])).filter((n) => n >= 1 && n <= 5);
  return { score: values.length ? values.reduce((a, b) => a + b, 0) / values.length : null, scored: values.length };
}

export function scoreTone(score: number | null): Tone {
  if (score === null) return TONES.grey;
  return score >= 4 ? TONES.green : score >= 3 ? TONES.yellow : TONES.amber;   // red is kept for rejection and errors
}

export function scoreLabel(score: number | null): string {
  if (score === null) return "Not scored";
  return score >= 4 ? "Strong" : score >= 3 ? "Moderate" : "Weak";
}

// --- Formatting ---------------------------------------------------------------

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatDate(value: Value): string {
  const [y, m, d] = String(value).slice(0, 10).split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

export function formatMoney(value: Value): string {
  return "$" + Math.round(Number(value)).toLocaleString("en-US");
}

export function isDateField(name: string): boolean {
  return name === "Date Entered" || name === "Last Updated" || fieldDef(name)?.type === "date";
}

/** How one stored value reads on screen. */
/** Display form of a stage label: "5 - Execution" is shown "5 – Execution", with a no-break space
 *  (U+00A0) each side of the en dash, so the space is visible and the number and dash never split from the name. A
 *  word joiner (U+2060, zero width) follows the dash: line breaking allows a break after an en dash even before a
 *  no-break space, and the joiner forbids it. Stored names keep their hyphen; only what people read changes. */
export const dashed = (v: unknown) => String(v ?? "").replace(/^(\d+) - /, "$1\u00a0\u2013\u2060\u00a0");

export function showValue(name: string, value: Value | undefined): string {
  if (isEmpty(value)) return "—";
  if (Array.isArray(value)) return value.join(", ");
  if (isPerSfa(value)) return Object.entries(value).map(([sfa, n]) => `${sfa} ${n}`).join(" · ");
  if (fieldDef(name)?.type === "money") return formatMoney(value!);
  if (isDateField(name)) return formatDate(value!);
  return dashed(value);
}

/** The local calendar day of a stored date ("2026-04-12") or timestamp ("2026-04-12T16:00:00+00:00"), as "YYYY-MM-DD". */
export function localDay(iso: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Whole calendar days from a stored date or timestamp to today (0 = today; never negative). */
export function calendarDaysSince(iso: string): number {
  const [y, m, d] = localDay(iso).split("-").map(Number);
  const [ty, tm, td] = todayIso().split("-").map(Number);
  return Math.max(0, Math.round((new Date(ty, tm - 1, td).getTime() - new Date(y, m - 1, d).getTime()) / 86_400_000));
}

/** A wait as people say it: "3 days" under two weeks, "5 weeks" under nine, then months, then years.
 *  0 days gives "" (the caller says "today" in its own words). */
export function waitedFor(days: number): string {
  const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  if (days < 1) return "";
  if (days < 14) return unit(days, "day");
  if (days < 63) return unit(Math.floor(days / 7), "week");
  if (days < 365) return unit(Math.floor(days / 30.44), "month");
  return unit(Math.floor(days / 365.25), "year");
}

export function daysSince(iso: Value): number {
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  const then = new Date(y, m - 1, d).getTime();
  return Math.floor((Date.now() - then) / 86_400_000);
}

/** The color tone for a value: SFAs and statuses have their own, everything else is grey. */
export function toneOf(name: string, value: Value | undefined): Tone {
  if (name === "SFA" || name === "Suggested SFA") return TONES[SFA_TONES[String(value)] ?? "grey"];
  if (name === "Status") return TONES[STATUS_TONES[String(value)] ?? "grey"];
  return TONES.grey;
}

/** The fields the search box looks in (the database's search_text holds the same ones). */
export const SEARCH_FIELDS = ["Title", "Description", "Principal Investigator", "Lead Scientist", "Partner Organizations",
  "Sponsor Area / Target", "Status Notes", "Risk Notes", "Archive Reason", "Evaluator Notes", "Capabilities", "Skills Needed",
  "GSFC Role", "FY27 Use Case Focus", "Project Manager (Formulation)", "Project Manager (Implementation)",
  "Mission Systems Engineer", "Workforce", "Submitter Email"];

export function matchesSearch(proposal: Proposal, text: string): boolean {
  const words = SEARCH_FIELDS;
  const haystack = words.map((w) => showValue(w, proposal[w])).join(" ").toLowerCase();
  return haystack.includes(text.toLowerCase());
}

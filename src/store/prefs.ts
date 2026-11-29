// Personal settings (filters, columns, sort, theme...): saved per person in the database's user_prefs table, so they
// follow the person to any computer. localStorage only caches them for a fast first paint.
import { useQuery } from "@tanstack/react-query";
import { TRACKER_COLUMNS } from "../config";
import { KEY, backend, queryClient } from "./queries";

// --- Personal settings ----------------------------------------------------------
// GLOBAL RULE: every personal setting follows the person across computers and browsers. Column order, visible
// columns, widths, sort, filters, search, the "All SFAs" and "My work types" switches, dismissed tips, and any
// future preference live in the database's user_prefs table, keyed by person. localStorage is only a fast cache for
// the first paint; the database's copy replaces it as soon as it loads.
// The key is the demo's person name. Once sign-in exists it becomes the Supabase Auth user id (auth.uid()).

export type Prefs = Record<string, unknown>;
const PREF_SAVE_DELAY = 300; // ms: a burst of changes (typing in the search box, dragging) is one save
const prefsKey = (person: string) => [...KEY.prefs, person];
const cacheKey = (person: string) => `osdi.prefs.${person}`;
/** Changes not yet confirmed by the database, by `person\nkey`: they win over what a fetch brings back. */
export const unsaved = new Map<string, { value: unknown; timer?: ReturnType<typeof setTimeout> }>();

function readCache(person: string): Prefs | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(cacheKey(person)) ?? "null");
    return v && typeof v === "object" && !Array.isArray(v) ? v : undefined;
  } catch { return undefined; }
}
/** One setting from this browser's cached copy: for the first paint, before the database answers. */
export function cachedPref(person: string, key: string): unknown {
  return readCache(person)?.[key];
}
function writeCache(person: string, prefs: Prefs) {
  try { localStorage.setItem(cacheKey(person), JSON.stringify(prefs)); } catch { /* no storage: the database still has it */ }
}

/** Settings earlier versions kept only in this browser, moved into the database on first load. */
function legacyPrefs(person: string): [string, string, (raw: string) => unknown][] {
  return [
    [`osdi.columns.tracker.${person}`, "columns.tracker", (raw) => JSON.parse(raw)],
    [`osdi.myWorkTypes.${person}`, "switch.myWorkTypes", (raw) => raw !== "off"],
    [`osdi.allSfas.${person}`, "switch.allSfas", (raw) => raw === "on"],
  ];
}

/** Portfolio's one table replaces the Tracker's and the Archive's settings: their columns, widths, sort and filters
 * merge into `*.portfolio`, once (the marker `migrated.portfolio`). */
export const PORTFOLIO_MIGRATED = "migrated.portfolio";
export function portfolioMigration(stored: Prefs): Record<string, unknown> {
  const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null);
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((c): c is string => typeof c === "string") : null);
  const out: Record<string, unknown> = {};
  const [ct, ca] = [list(stored["columns.tracker"]), list(stored["columns.archive"])];
  if (ct || ca) {
    const cols = [...(ct ?? TRACKER_COLUMNS)];
    const after = (col: string, anchor: string) => {
      if (cols.includes(col)) return;
      const at = cols.indexOf(anchor);
      cols.splice(at < 0 ? cols.length : at + 1, 0, col);
    };
    after("SFA Priority", cols.includes("Stage") ? "Stage" : "Title");
    after("Status", "SFA Priority");
    after("Archive Reason", "Status");
    for (const c of ca ?? []) if (!cols.includes(c) && c !== "Last Updated") cols.push(c);
    if (!cols.includes("Last Updated")) cols.push("Last Updated");
    out["columns.portfolio"] = cols;
  }
  const [wt, wa] = [obj(stored["widths.tracker"]), obj(stored["widths.archive"])];
  if (wt || wa) out["widths.portfolio"] = { ...wa, ...wt };
  const sort = stored["sort.tracker"] ?? stored["sort.archive"];
  if (sort) out["sort.portfolio"] = sort;
  const [ft, fa] = [obj(stored["filters.tracker"]), obj(stored["filters.archive"])];
  if (ft || fa) {
    const picked: Record<string, unknown> = { ...(obj(ft?.picked) ?? {}) };
    for (const [k, vs] of Object.entries(obj(fa?.picked) ?? {})) {
      if (!(Array.isArray(picked[k]) && (picked[k] as unknown[]).length)) picked[k] = vs;
    }
    const search = typeof ft?.search === "string" && ft.search.trim() ? ft.search : typeof fa?.search === "string" ? fa.search : "";
    out["filters.portfolio"] = { picked, search };
  }
  return out;
}

async function loadPrefs(person: string): Promise<Prefs> {
  const stored = await backend.prefs(person);
  for (const [oldKey, key, parse] of legacyPrefs(person)) {
    let raw: string | null = null;
    try { raw = localStorage.getItem(oldKey); } catch { break; }
    if (raw === null) continue;
    if (!(key in stored)) {
      try {
        stored[key] = parse(raw);
        await backend.setPref(person, key, stored[key]);
      } catch { /* unreadable old value: skip it */ }
    }
    try { localStorage.removeItem(oldKey); } catch { /* ignore */ }
  }
  if (!(PORTFOLIO_MIGRATED in stored)) {
    try {
      const moved = portfolioMigration(stored);
      for (const [key, value] of Object.entries(moved)) {
        if (key in stored) continue;
        stored[key] = value;
        await backend.setPref(person, key, value);
      }
      stored[PORTFOLIO_MIGRATED] = true;
      await backend.setPref(person, PORTFOLIO_MIGRATED, true);
    } catch { /* tried again on the next load */ }
  }
  for (const [id, change] of unsaved) {
    const [who, key] = id.split("\n");
    if (who !== person) continue;
    if (change.value === null) delete stored[key]; else stored[key] = change.value;
  }
  writeCache(person, stored);
  return stored;
}

/** This person's settings: the cached copy at once, then the database's. */
export function usePrefs(person: string) {
  return useQuery({ queryKey: prefsKey(person), queryFn: () => loadPrefs(person), placeholderData: () => readCache(person) });
}

/** Change one setting: the screen updates at once, the database a moment later. null = back to the default. */
export function setPref(person: string, key: string, value: unknown) {
  queryClient.setQueryData<Prefs>(prefsKey(person), (old) => {
    const next = { ...(old ?? readCache(person) ?? {}) };
    if (value === null || value === undefined) delete next[key]; else next[key] = value;
    writeCache(person, next);
    return next;
  });
  const id = `${person}\n${key}`;
  clearTimeout(unsaved.get(id)?.timer);
  const entry: { value: unknown; timer?: ReturnType<typeof setTimeout> } = { value: value ?? null };
  entry.timer = setTimeout(() => {
    entry.timer = undefined;
    backend.setPref(person, key, entry.value)
      .catch(() => { /* kept on screen and in the cache; the next change saves it again */ })
      // keep overriding fetches for a moment, in case one started before this save landed
      .finally(() => setTimeout(() => { if (unsaved.get(id) === entry) unsaved.delete(id); }, 3000));
  }, PREF_SAVE_DELAY);
  unsaved.set(id, entry);
}

/** One setting and its setter. Falls back to `fallback` until it's been set (or after "reset to default"). */
export function usePref<T>(person: string, key: string, fallback: T): [T, (value: T | null) => void] {
  const prefs = usePrefs(person).data;
  const value = prefs && key in prefs ? (prefs[key] as T) : fallback;
  return [value, (next) => setPref(person, key, next)];
}

/** Have this person's settings arrived (from the cache or the database)? Tables wait for them. */
export function usePrefsReady(person: string): boolean {
  return usePrefs(person).data !== undefined;
}

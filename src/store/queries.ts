// The hooks screens use to read (useStats, useProposalPage, useQueue...) and the functions they call to save
// (saveProposal, decideIntake, advanceStage...). Which backend answers is decided once, below.
import { useEffect, useRef } from "react";
import { QueryClient, keepPreviousData, useQuery } from "@tanstack/react-query";
import { HAS_BACKEND } from "../supabase-config";
import { DEMO_FEATURES } from "../flags";
import { worstCaseData } from "../dev/worst-case";
import {
  AUTHORIZATION_PATHS, DEFAULT_WORKFLOW, FIELDS, GATE_DECISIONS, ListName, PENDING_INTAKE, PIPR_DEFAULTS, SFAS,
  WorkflowDef,
} from "../config";
import { Access, FormError, ListsState, Proposal, Value, Visibility, checkRequired, sameValue, todayIso } from "../logic";
import { setWorkflow, stages, workflowDef, workflowMeta } from "../workflow-rules";
import { localBackend } from "./backend-demo";
import { supabaseBackend } from "./backend-live";
import { unsaved } from "./prefs";
import { Advance, Backend, Change, IntakeDecision, NOT_SET, NOT_SET_REFUSED, PageQuery, QueueQuery, SEED } from "./types";

/** DEV ONLY (break-ui), and only with demo features on (VITE_DEMO_FEATURES): ?data=worst | empty | one | huge runs the
 * app in this browser on a worst-case fixture. */
export const DEV_DATA = DEMO_FEATURES && import.meta.env.DEV && typeof location !== "undefined"
  ? new URLSearchParams(location.search).get("data") : null;
const devSeed = DEMO_FEATURES && DEV_DATA ? worstCaseData(DEV_DATA, SEED) : null;
// The database when one is configured (VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY), otherwise demo mode: the same
// queries against an in-memory copy of the sample data in this browser.
export const backend: Backend = devSeed ? localBackend(devSeed) : HAS_BACKEND ? supabaseBackend() : localBackend();
/** Is the app on the shared database? false = demo mode (data stays in this browser). */
export const isLive = backend.live;
export const SAMPLE_COUNT = SEED.length;

// --- Reading: one hook per kind of question -----------------------------------

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,          // the live feed keeps answers fresh; this is only a safety net
      refetchOnWindowFocus: true, // coming back to a tab after a while refreshes what's on screen
      retry: 2,
    },
  },
});

export const KEY = {
  prefs: ["osdi-prefs"],   // not under "osdi": live updates and demo resets don't touch personal settings
  everything: ["osdi"],
  proposals: ["osdi", "proposals"],
  settings: ["osdi", "settings"],
  access: ["osdi", "settings", "access"],
  lists: ["osdi", "settings", "lists"],
};

export function useAccess() {
  return useQuery({ queryKey: KEY.access, queryFn: () => backend.access() });
}

export function useLists() {
  return useQuery({ queryKey: KEY.lists, queryFn: () => backend.lists() });
}

export function useStats(vis: Visibility | undefined) {
  return useQuery({
    queryKey: [...KEY.proposals, "stats", vis],
    queryFn: () => backend.stats(vis!),
    enabled: !!vis,
    placeholderData: keepPreviousData,
  });
}

export function useProposal(id: number) {
  return useQuery({ queryKey: [...KEY.proposals, "one", id], queryFn: () => backend.get(id) });
}

/** A proposal's Activity Log, newest first. Refreshes with the proposal whenever anything changes. */
export function useActivity(id: number) {
  return useQuery({ queryKey: [...KEY.proposals, "activity", id], queryFn: () => backend.activity(id) });
}

const pageKey = (q: PageQuery) => [...KEY.proposals, "page", q];

/** One page of a table. The next page is fetched in the background, so "Next" is instant. */
export function useProposalPage(q: PageQuery | undefined) {
  const result = useQuery({
    queryKey: q ? pageKey(q) : [...KEY.proposals, "page", "waiting"],
    queryFn: () => backend.page(q!),
    enabled: !!q,
    placeholderData: keepPreviousData,
  });
  const total = result.data?.total ?? 0;
  const signature = JSON.stringify(q);
  useEffect(() => {
    if (!q || result.isPlaceholderData || (q.page + 1) * q.pageSize >= total) return;
    const next = { ...q, page: q.page + 1 };
    queryClient.prefetchQuery({ queryKey: pageKey(next), queryFn: () => backend.page(next) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, total, result.isPlaceholderData]);
  return result;
}

export function useVisibleCount(vis: Visibility | undefined) {
  return useQuery({ queryKey: [...KEY.proposals, "count", vis], queryFn: () => backend.count(vis!), enabled: !!vis });
}

export function useIntakeCount(enabled = true) {
  return useQuery({ queryKey: [...KEY.proposals, "intake-count"], queryFn: () => backend.intakeCount(), enabled });
}

export function useLatest(n: number) {
  return useQuery({ queryKey: [...KEY.proposals, "latest", n], queryFn: () => backend.latest(n) });
}

/** Keep this screen live. `onArrival` hears about each new proposal (not the sample ones a reset puts back). */
export function useLiveUpdates(onArrival?: (p: Proposal) => void) {
  const arrival = useRef(onArrival);
  arrival.current = onArrival;
  useEffect(() => {
    const pending = new Set<Change["scope"]>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = () => {
      timer = undefined;
      for (const scope of pending) queryClient.invalidateQueries({ queryKey: KEY[scope] }); // refetches only what's on screen
      if (pending.has("everything")) queryClient.invalidateQueries({ queryKey: KEY.prefs });   // back after a dropped connection
      pending.clear();
    };
    const unsubscribe = backend.subscribe((change) => {
      if (change.inserted && change.inserted.ID > SEED.length) arrival.current?.(change.inserted);
      pending.add(change.scope);
      timer ??= setTimeout(flush, 300); // a burst of changes becomes one refresh every 0.3 s
    });
    return () => { clearTimeout(timer); unsubscribe(); };
  }, []);
}

// --- Writing ------------------------------------------------------------------

/** Build a new proposal from the intake form. It waits in Intake until the core team reviews it. `person` submitted it
 * (Submitted By: the signed-in person, or the public form's typed name); `pi` is its Principal Investigator if someone
 * else (staff may name another PI; edit rights while Pending still follow Submitted By). */
export function newProposalRecord(person: string, values: Record<string, Value>, sfaGuess: string,
  extra: Record<string, Value> = {}, pi: string = person): Record<string, Value> {
  const record: Record<string, Value> = Object.fromEntries(FIELDS.map((f) => [f.name, f.type === "multi" ? [] : null]));
  Object.assign(record, values, extra);
  const today = todayIso();
  Object.assign(record, {
    SFA: [],
    "Suggested SFA": sfaGuess,
    Status: PENDING_INTAKE,
    Stage: stages()[0].label,
    "Intake Decision": "Pending",
    "Authorization Path": AUTHORIZATION_PATHS[0],
    "Last Gate Decision": GATE_DECISIONS[0],
    "Principal Investigator": pi,
    "Submitted By": person,
    "Date Entered": today,
    "Last Updated": today,
  });
  checkRequired(record);
  return record;
}

/** `extra` carries things the proposer doesn't edit later, like the public form's Submitter Email. */
export async function submitProposal(person: string, values: Record<string, Value>, sfaGuess: string,
  extra: Record<string, Value> = {}, pi: string = person): Promise<Proposal> {
  const record = newProposalRecord(person, values, sfaGuess, extra, pi);
  const id = await backend.insert(record);
  queryClient.invalidateQueries({ queryKey: KEY.proposals });
  return { ...record, ID: id };
}

/** Save edits to some fields of one proposal. Only changed fields are sent, and the database logs them
 * under `actor` (the demo's person switcher). Returns the names of the fields that changed. */
export async function saveProposal(proposal: Proposal, values: Record<string, Value>, actor: string): Promise<string[]> {
  const changed = Object.keys(values).filter((k) => !sameValue(proposal[k], values[k]));
  checkRequired({ ...proposal, ...values });
  if (changed.length) {
    const changes = Object.fromEntries(changed.map((k) => [k, values[k]]));
    await backend.update(proposal.ID, { ...changes, "Last Updated": todayIso() }, actor);
    await queryClient.invalidateQueries({ queryKey: KEY.proposals });
  }
  return changed;
}

/** The core team's intake review, done by the database in one step (it refuses if someone already decided):
 * accept into one or more SFAs, or deny straight to the Archive. */
export async function decideIntake(proposal: Proposal, actor: string, d: IntakeDecision) {
  if (d.accept && !d.sfas.length) throw new Error("Pick at least one SFA.");
  if (!d.accept && !d.reason.trim()) throw new Error("Please give an Archive Reason (it's shown with the work item).");
  const decision = d.accept ? { ...d, sfas: SFAS.filter((s) => d.sfas.includes(s)) } : d;
  // Fill in whether it usually goes to PIPR, from its work type, unless someone already said
  const extra: Record<string, Value> = d.accept && !proposal["Goes to PIPR"]
    ? { "Goes to PIPR": PIPR_DEFAULTS[String(proposal["Work Type"])] ?? null } : {};
  await backend.decideIntake(proposal.ID, actor, decision, extra);
  await queryClient.invalidateQueries({ queryKey: KEY.proposals });
}

/** Send an archived proposal back to Intake for another review. */
export async function returnToIntake(proposal: Proposal, actor: string, note: string) {
  await backend.returnToIntake(proposal.ID, actor, note);
  await queryClient.invalidateQueries({ queryKey: KEY.proposals });
}

/** Move to the next stage that applies (the database checks it's the next one). At a gate, pass the decision. */
export async function advanceStage(proposal: Proposal, actor: string, a: Advance) {
  await backend.advanceStage(proposal.ID, actor, a);
  await queryClient.invalidateQueries({ queryKey: KEY.proposals });
}

/** Send back to an earlier stage (core team, or a manager of one of its SFAs), with a reason. */
export async function sendBackStage(proposal: Proposal, actor: string, stage: number, reason: string) {
  await backend.sendBack(proposal.ID, actor, stage, reason);
  await queryClient.invalidateQueries({ queryKey: KEY.proposals });
}

/** The files and links this person sees on a proposal (proposers: theirs plus the shared ones). */
export function useFiles(id: number, actor: string) {
  return useQuery({ queryKey: [...KEY.proposals, "files", id, actor], queryFn: () => backend.files(id, actor) });
}
async function afterFiles(id: number) {
  await queryClient.invalidateQueries({ queryKey: [...KEY.proposals, "files", id] });
  await queryClient.invalidateQueries({ queryKey: [...KEY.proposals, "activity", id] });
}
export async function addFile(id: number, actor: string, file: Blob, name: string, mime: string, shared: boolean) {
  try { await backend.addFile(id, actor, file, name, mime, shared); } finally { await afterFiles(id); }
}
export async function addLink(id: number, actor: string, title: string, url: string, shared: boolean) {
  await backend.addLink(id, actor, title, url, shared);
  await afterFiles(id);
}
export async function removeFile(id: number, fileId: number, actor: string) {
  await backend.removeFile(fileId, actor);
  await afterFiles(id);
}
export const fileUrl = (path: string) => backend.fileUrl(path);

/** One SFA's ranking (for "Ranked #2 of 15 in HITS" and the "this moves N proposals" warning). */
export function useSfaRanks(sfa: string, enabled = true) {
  return useQuery({ queryKey: [...KEY.proposals, "ranks", sfa], queryFn: () => backend.sfaRanks(sfa), enabled });
}

/** Rank a proposal within one SFA (null = take it out). The database moves the others and logs every move. */
export async function setSfaRank(proposal: Proposal, sfa: string, rank: number | null, actor: string): Promise<number> {
  const moved = await backend.setRank(proposal.ID, sfa, rank, actor);
  await queryClient.invalidateQueries({ queryKey: KEY.proposals });
  return moved;
}

/** Reopen a finished proposal (core team), with a reason. */
export async function reopenProposal(proposal: Proposal, actor: string, reason: string) {
  await backend.reopen(proposal.ID, actor, reason);
  await queryClient.invalidateQueries({ queryKey: KEY.proposals });
}

/** What needs this person now (the Tasks page). Refreshes with every change, like the rest. */
export function useQueue(q: QueueQuery | null) {
  return useQuery({ queryKey: [...KEY.proposals, "queue", q], queryFn: () => backend.queue(q!), enabled: !!q });
}

/** Keep the database's field rules the same as config.ts, and store OSDI's default stages the first time. */
export function useWorkflowSync() {
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (await backend.workflowVersion() !== workflowMeta().version && !cancelled) {
          await backend.syncWorkflow();
          queryClient.invalidateQueries({ queryKey: KEY.proposals });
        }
        if (!cancelled && !(await backend.workflowDef())) {
          await backend.initWorkflow(DEFAULT_WORKFLOW);
          queryClient.invalidateQueries({ queryKey: KEY.everything });
        }
      } catch { /* tried again on the next visit */ }
    })();
    return () => { cancelled = true; };
  }, []);
}

/** OSDI's stages, from the database (the same for everyone; live). The app switches to them as they arrive. */
export function useWorkflowDef() {
  const result = useQuery({ queryKey: [...KEY.settings, "workflow"], queryFn: () => backend.workflowDef() });
  if (result.data) setWorkflow(result.data);
  return result;
}

export function useStageCounts(enabled: boolean) {
  return useQuery({ queryKey: [...KEY.proposals, "stage-counts"], queryFn: () => backend.stageCounts(), enabled });
}

export function useWorkflowHistory() {
  return useQuery({ queryKey: [...KEY.settings, "workflow-history"], queryFn: () => backend.workflowHistory() });
}

/** Save a new version of OSDI's stages (Core Team). `moves`: removed stage id -> stage id for the proposals in it. */
export async function saveWorkflow(def: WorkflowDef, actor: string, moves: Record<string, string>, note: string) {
  const saved = await backend.saveWorkflow(def, actor, moves, note);
  await queryClient.invalidateQueries({ queryKey: KEY.everything });
  return saved;
}
export { workflowDef as currentWorkflowDef };

/** Change one person's SFAs. The screen updates at once; the database catches up. */
export async function saveAccess(access: Access, person: string, sfas: string[]) {
  if (!sfas.length) throw new FormError(`${person} needs at least one SFA. Add another SFA before removing this one.`);
  const next = { ...access, [person]: sfas };
  queryClient.setQueryData(KEY.access, next);
  try {
    await backend.setAccess(next);
  } finally {
    queryClient.invalidateQueries({ queryKey: KEY.access });
  }
}

/** Change one dropdown list: its active options and its deactivated ones (kept on old records, hidden from pickers). */
export async function saveList(lists: ListsState, name: ListName, active: string[], inactive: string[]) {
  if ([...active, ...inactive].some((o) => o.trim().toLowerCase() === NOT_SET.toLowerCase())) throw new Error(NOT_SET_REFUSED);
  const next: ListsState = { active: { ...lists.active, [name]: active }, inactive: { ...lists.inactive, [name]: inactive } };
  queryClient.setQueryData(KEY.lists, next);
  try {
    await backend.setLists(next);
  } finally {
    queryClient.invalidateQueries({ queryKey: KEY.lists });
  }
}

// Leaving the page: send any settings still waiting for their save
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => {
    for (const [id, change] of unsaved) {
      if (!change.timer) continue;
      clearTimeout(change.timer);
      const [person, key] = id.split("\n");
      backend.setPref(person, key, change.value).catch(() => {});
    }
  });
}

export async function resetDemo() {
  await backend.reset();
  await queryClient.invalidateQueries({ queryKey: KEY.everything });
}

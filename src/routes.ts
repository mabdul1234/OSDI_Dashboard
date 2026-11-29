// ROUTES - each page's address, its name, and the side menu. Who may open what comes from the page lists in config.ts
// (pagesFor), so the role rules live in one place.
import { isCoreTeam, isProposer, pagesFor } from "./logic";

/** Every old address and its new home. Old addresses keep working for good. */
export const REDIRECTS: Record<string, string> = {
  queue: "tasks", intake: "tasks", "needs-you": "tasks", "needs-you/intake": "tasks", "needs-you/intake-table": "tasks/intake-table",
  overview: "dashboard", tracker: "portfolio",
  // Portfolio's closed segments, retired: closed work is the Archive again
  "portfolio/completed": "archive", "portfolio/rejected": "archive", "portfolio/closed": "archive", "portfolio/all": "archive",
  workflow: "settings/workflow", lists: "settings/lists", permissions: "settings/people",
};

/** Each route: its name (page heading, tab title, Back label) and the page list entry it is built from (which sets
 * who may open it). */
export const ROUTES: Record<string, { name: string; from: string }> = {
  dashboard: { name: "Dashboard", from: "Dashboard" },
  tasks: { name: "Tasks", from: "My queue" },
  "tasks/intake-table": { name: "Intake Decisions", from: "Intake" },
  portfolio: { name: "Work Tracker", from: "Proposal Tracker" },
  "portfolio/new": { name: "New Item", from: "Proposal Tracker" },
  archive: { name: "Archive", from: "Archive" },
  ideas: { name: "Idea Bank", from: "Archive" },
  "settings/workflow": { name: "Workflow", from: "Workflow" },
  "settings/lists": { name: "Lists", from: "Lists" },
  "settings/people": { name: "People & Access", from: "Permissions" },
  mine: { name: "My Work", from: "My Proposals" },
  "mine/new": { name: "My Work", from: "My Proposals" },
};

/** The routes this person may open: a route is allowed when the page it is built from is in their page list. */
export function routesFor(person: string): string[] {
  const pages = pagesFor(person);
  return Object.keys(ROUTES).filter((r) => pages.includes(ROUTES[r].from));
}

export interface MenuItem { route: string; label: string; icon: string }
/** The side menu. Proposers: My work only. Everyone else: the jobs, with closed work in the Archive. */
export function menuFor(person: string): MenuItem[] {
  if (isProposer(person)) return [{ route: "mine", label: "My Work", icon: "description" }];
  return [
    { route: "dashboard", label: "Dashboard", icon: "dashboard" },
    { route: "tasks", label: "Tasks", icon: "check" },
    { route: "portfolio", label: "Work Tracker", icon: "list" },
    { route: "archive", label: "Archive", icon: "archive" },
    { route: "ideas", label: "Idea Bank", icon: "lightbulb" },
  ];
}

/** Settings in the gear, in order. Lists and People & access: Director only (PERMISSION_ADMINS, via pagesFor). */
export const SETTINGS: MenuItem[] = [
  { route: "settings/workflow", label: "Workflow", icon: "flow" },
  { route: "settings/lists", label: "Lists", icon: "tune" },
  { route: "settings/people", label: "People & Access", icon: "lock" },
];
/** The gear (Settings, Reset demo data, Student QR code) is the Core Team's. */
export const hasGear = (person: string) => isCoreTeam(person);

/** The menu item a route belongs to ("portfolio/new" → "portfolio"). */
export const menuRouteOf = (route: string) => route.split("/")[0];

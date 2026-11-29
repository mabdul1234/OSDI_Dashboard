# OSDI Dashboard — Technical Reference (v1.0)

For whoever maintains or extends the app. The [README](../README.md) covers what it does and how to deploy it; the
User's, Owner's and Implementation Guides cover day-to-day use and hosting at NASA.

---

## 1. Architecture

```
 Browser (React single-page app)                       Supabase (PostgreSQL)
 ┌──────────────────────────────────┐                ┌─────────────────────────────────────┐
 │ pages/, work-item/, components/  │                │ tables: proposals, settings,        │
 │        │  hooks (React Query)    │   anon key     │   proposal_activity, workflow_      │
 │        ▼                         │ ─────────────► │   history, proposal_files,          │
 │ store/queries.ts                 │  RPC + select  │   user_prefs                        │
 │        │                         │                │ functions: update_proposal,         │
 │        ├─ backend-live.ts ───────┼──────────────► │   decide_intake, advance_stage, ... │
 │        └─ backend-demo.ts        │ ◄───────────── │ Realtime: proposals, settings       │
 │           (in-browser, seed.json)│  live changes  │ Storage: bucket for files           │
 └──────────────────────────────────┘                └─────────────────────────────────────┘
```

- **Static site.** `npm run build` outputs plain files in `dist/`. Any static host works (Vercel today).
- **One data layer.** Every screen reads and writes through `src/store/`. It picks a backend once at start-up:
  - **Live:** `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are set → `backend-live.ts`.
  - **Demo:** they are not → `backend-demo.ts`, an in-browser copy of `seed.json`. Nothing is shared, and a banner
    says so.
- **The database enforces the rules.** All changes go through SQL functions in `supabase/schema.sql`, which check
  permissions, stage order and required fields. The app checks the same rules first so it can explain problems, but
  the database is the authority.
- **Live updates.** Open dashboards subscribe to changes on `proposals` and `settings`, so edits appear without a
  refresh.

## 2. Stack

| Part | Version | Notes |
|---|---|---|
| React + TypeScript | 18 / 5 | Function components and hooks only |
| Vite | 5 | Dev server and build; `vite.config.ts` turns env flags into build-time constants |
| @tanstack/react-query | 5 | Caching, loading states, refetch after saves |
| @supabase/supabase-js | 2.45 | Database, Realtime, Storage |
| @nasa-hds/core | 0.10 | NASA Horizon Design System (on USWDS): components, tokens, data-viz palette |

Commands: `npm install`, `npm run dev` (http://localhost:5173), `npm run build`, `npx tsc --noEmit`, `npx eslint src`.

## 3. Folder map

| Path | What's in it |
|---|---|
| `src/config.ts` | **Start here.** SFAs, statuses, work types, lists, fields and sections, default workflow stages, columns, quick-info boxes, people and roles, which pages each role opens, app title and logo |
| `src/main.tsx` | Entry point: loads the design system, then the app's styles in cascade order, then renders `App` |
| `src/App.tsx` | Header (logo, Prototype tag, search, person menu with Appearance), side menu, page switching |
| `src/routes.ts` | Hash routes, menu items and order, redirects from old addresses |
| `src/identity.ts` | Who the current person is. **Real sign-in plugs in here** (see §8) |
| `src/flags.ts` | Build-time switches: `DEMO_FEATURES`, `STUDENT_QR`, `PUBLIC_URL` |
| `src/supabase-config.ts` | Reads the database URL and anon key; `HAS_BACKEND` |
| `src/logic.ts` | Permission rules (`canSee`, `canEditField`, `pagesFor`…), form checks, formatting, search |
| `src/workflow-rules.ts` | Which stages apply to an item, what each still needs, the next step. Mirrors the `wf_*` SQL functions |
| `src/appearance.ts` | The seven themes and how one is applied |
| `src/charts.tsx` | Dashboard charts, drawn as plain SVG from counts the database adds up |
| `src/files.tsx` | Files & Links section (up to 10 per item, private storage, signed links) |
| `src/motion.tsx`, `src/motion.css` | Small transition helpers; all off under `prefers-reduced-motion` |
| `src/public-pages.tsx` | Submit Work form (`#/submit`) and Student QR Code page (`#/qr`) |
| `src/pages/` | One file per page: `dashboard`, `tasks` (Tasks + Intake table), `work-tracker`, `archive` (Archive + Idea Bank), `my-work` (proposer view), `settings` (Lists, People & Access), `workflow-settings`. `table.tsx` holds the shared table logic (`useTable`); `shared.tsx` holds page props and messages |
| `src/work-item/` | A work item's page: `page.tsx` (layout, section links), `top.tsx` (stage tracker, Missing Info, quick-info boxes), `sections.tsx`, `strategic.tsx` (scores and SFA ranking), `workflow.tsx` (the Workflow section), `actions.tsx` (Intake review, Reopen, Return to Intake), `activity.tsx` (Activity Log) |
| `src/components/` | Shared UI: `basics.tsx` (icons, logo, messages, tags), `fields.tsx` (field display and inputs), `table.tsx` (tables, Edit Columns, paging), `filters.tsx` (search, filters, More Filters, Edit Filters) |
| `src/store/` | `types.ts` (shapes), `queries.ts` (hooks and save functions the pages call), `backend-live.ts`, `backend-demo.ts`, `prefs.ts` (per-person saved settings) |
| `src/styles/` | App CSS, imported in this order: `tokens`, `base`, `components`, `pages`, `responsive`, `theme`, `layout` |
| `src/palettes/` | Theme colors: `space.css`, `classic.css`, `paper.css`, `variants.css` (Graphite, Steel Blue, Slate & Cyan, Midnight) |
| `src/seed.json`, `src/seed-files.json` | 55 invented sample items and their sample files |
| `src/dev/worst-case.ts` | Development only: stress-test data (`?data=worst\|empty\|one\|huge`) |
| `supabase/schema.sql` | The whole database. Safe to re-run |
| `public/brand/` | `nasa-logo.svg` |
| `prototype/` | v0.1 Python/Streamlit prototype, kept for reference |

## 4. How data flows

**Reading.** A page calls a hook from `store/queries.ts` (for example `useProposalPage`, `useStats`, `useQueue`).
The hook asks the active backend. The live backend runs a filtered, paged `select` or an RPC such as
`proposal_stats`, so the browser never loads every row. React Query caches the result.

**Writing.** A save function (for example `saveProposal`, `decideIntake`, `advanceStage`) calls one SQL function and
passes the current person as `p_actor`. On success the related queries refetch. If the database refuses, its message
is shown to the person.

**Live updates.** `useLiveUpdates` subscribes to Realtime. A change elsewhere refreshes the affected queries, and
the header briefly shows that something arrived.

**Personal settings.** Column choices, filter layouts and theme are stored per person in `user_prefs` through `usePref`, so they
follow the person to any computer (`localStorage` only caches them for a fast first load). Writes are batched briefly so typing doesn't flood the database.

### Data model

Each work item is one row in `proposals`: an `id` plus a `data` JSON object whose keys are the field names in
`config.ts` `FIELDS` (for example `"Title"`, `"SFA"`, `"Status"`, `"Stage"`). Adding a field to `FIELDS` needs no
database change. Computed values (strategic score, current stage, completion, next step) are filled by triggers.

| Table | Holds |
|---|---|
| `proposals` | Work items (`data` JSON, timestamps) |
| `proposal_activity` | The Activity Log: who did what, when, and the field changes |
| `settings` | Shared settings by key: `access` (SFAs each manager manages), `lists` (dropdown values), `workflow` (stage definitions) |
| `workflow_history` | Every saved version of the workflow |
| `proposal_files` | File and link records (the files themselves are in Storage) |
| `user_prefs` | Per-person settings (key ≤ 100 characters, value < 20 KB) |

### Database functions the app calls

| Function | Does |
|---|---|
| `update_proposal(id, changes, actor)` | Saves field edits after checking the person may edit each field; logs the changes. Also used to edit Intake Notes |
| `decide_intake(id, actor, accept, sfas, …)` | Accepts or declines a submitted item at Intake (Core Team only) |
| `return_to_intake(id, actor, note)` | Sends an accepted item back to Intake |
| `advance_stage(id, actor, gate_decision, …)` | Completes the current stage and moves to the next; records gate decisions |
| `send_back_stage(id, actor, stage, reason)` | Moves an item back to an earlier stage |
| `reopen_proposal(id, actor, reason)` | Reopens a finished item |
| `set_sfa_rank(id, sfa, rank, actor)` | Sets an item's priority rank within an SFA and shifts the others |
| `proposal_stats(sfas, work_types, pi)` | Counts for the Dashboard charts |
| `stage_counts()` | Items per stage (used when editing the workflow) |
| `save_workflow(def, actor, moves, note)` | Saves new stage definitions and moves items off removed stages |
| `init_workflow(default)` | Stores the default workflow the first time the app runs |
| `add_file`, `confirm_file`, `add_link`, `remove_file`, `list_files` | Files & Links |
| `reset_demo(seed, access, lists, workflow, …)` | Replaces all data with the sample set (demo only) |

Internal helpers (`wf_*`, `jnum`, `field_diff`, `strategic_score`, `check_*` triggers) support these and are not
called by the app directly.

## 5. Roles and permissions

People are defined in `config.ts` `PEOPLE`. Each has a title, what they **see** and what they **edit**:

| Role | Sees | Edits | Pages |
|---|---|---|---|
| OSDI Director | All | OSDI evaluation fields | All, plus Lists and People & Access (`PERMISSION_ADMINS`) |
| Chief Technologist / Chief Architect | All SFAs, filtered to technology or mission work types | Evaluation fields | Core pages, including Intake and Workflow |
| SFA Manager | Their SFA(s) | Evaluation fields on those | Tasks, Dashboard, Work Tracker, Archive |
| Proposer | Their own items | Proposal fields on their own items | My Proposals |

- `CORE_TEAM` reviews Intake, makes gate decisions and sets OSDI Priority.
- Managers' SFAs start from `PEOPLE` and can be changed on **People & Access** (stored in `settings.access`).
- Page lists (`EVALUATOR_PAGES`, `CORE_PAGES`, `ADMIN_PAGES`, `PROPOSER_PAGES`) use internal names:
  "My queue" = Tasks, "Proposal Tracker" = Work Tracker, "Permissions" = People & Access.

## 6. Workflow

The stages are OSDI's own and are edited on **Settings → Workflow**. They are stored in `settings.workflow`;
`DEFAULT_WORKFLOW` in `config.ts` is used until the first save. Each stage lists its fields, which work types it
applies to, which fields are required to finish it, and whether it ends in a gate decision.

The same rules run in two places, and they must stay in step:
- `src/workflow-rules.ts` — so the app can show Missing Info, the next step and the stage tracker.
- the `wf_*` functions in `schema.sql` — so the database enforces stage order and fills `Stage` and `Next Step`.

## 7. Configuration

**Environment variables** (build time; see `.env.example`). Anything starting with `VITE_` ends up in the browser,
so never put a secret in one.

| Variable | Default | Effect |
|---|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | empty | Database. Empty = demo mode |
| `VITE_DEMO_FEATURES` | on in demo mode, off with a database | Person switcher, Reset Demo Data, dev URL overrides |
| `VITE_DEFAULT_PERSON` | empty | Who the app opens as when nobody is signed in |
| `VITE_STUDENT_QR` | true | Student QR Code page |
| `VITE_PUBLIC_URL` | the current address | Where the QR code points |

**Common changes, all in `src/config.ts`:**

| To change… | Edit |
|---|---|
| SFAs, statuses, work types | `SFAS`, `STATUSES`, `WORK_TYPES` |
| Dropdown starting values | `DEFAULT_LISTS` (then use the Lists page) |
| A field: label, type, section, who edits it | `FIELDS` |
| Table columns | `TRACKER_COLUMNS`, `PORTFOLIO_COLUMNS`, `ARCHIVE_COLUMNS`, … and `COLUMN_LABELS` |
| Quick-info boxes on a work item | `QUICK_INFO` |
| People and roles | `PEOPLE`, `CORE_TEAM`, `PERMISSION_ADMINS` |
| App title, logo, Prototype tag | `APP_TITLE`, `LOGO_FILE`, `LOGO_ALT`, `PROTOTYPE_TAG` |

Menu names and order are in `src/routes.ts`.

### Themes

`src/appearance.ts` lists the seven themes. Applying one sets attributes on `<html>`:
- `data-palette` = `space` (Deep Space, the default), `classic` (NASA Classic) or `paper` (Paper).
- `data-variant` = `graphite`, `steel`, `cyan` or `midnight`, layered on the Deep Space palette.

Each theme sets the same CSS custom properties (`--ink`, `--surface`, `--accent`, `--band-bg`, `--label-bg`,
`--section-edge`, `--stage-current`, …). To add a theme, copy a block in `variants.css`, give it a new
`data-variant` name, and add it to `PALETTES`. The person's choice is saved as the `appearance` preference.

All app CSS sits in the `site` cascade layer, after the design system's layers (`uswds`, `hds-base`,
`hds-components`), so app rules win without `!important`.

## 8. Before real use: sign-in

Today nobody signs in. The demo's person switcher picks who you are, and every database function trusts the
`p_actor` name the browser sends. **That is acceptable for a demo and not for production.** Wiring sign-in has two
halves:

1. **App:** return the signed-in person's name from `signedInPerson()` in `src/identity.ts`. The comment block there
   describes three options: Supabase Auth (SSO/SAML), an OIDC provider such as NASA's identity provider, or an
   authenticating reverse proxy.
2. **Database:** stop trusting `p_actor`. Work out the person from the verified token (`auth.jwt()`), grant the
   functions to `authenticated` instead of `anon`, and tighten the row-level security policies. `schema.sql` marks
   these spots as demo-grade.

Then build with `VITE_DEMO_FEATURES=false`, which removes the switcher and Reset Demo Data from the build.

## 9. Deploying and updating

1. **Database:** in the Supabase SQL Editor, run `supabase/schema.sql`. Re-running it after changes is safe; it
   creates what's missing and replaces functions.
2. **Site:** Vercel builds on every push to `master` (`vercel.json`: `npm run build` → `dist`). Set the environment
   variables in Vercel, then redeploy for changes to take effect.
3. **Sample data:** open the site as the Director → **Settings (gear) → Reset Demo Data**.

**Never** put the Supabase `service_role` key or the database password in the app, the repository or Vercel's
`VITE_` variables. Only the Project URL and the anon public key belong there.

## 10. Testing tips

- **Any role:** in development builds with demo features on, add `?as=<name>` to the address, for example
  `?as=Dave%20Richardson`.
- **Stress data:** `?data=worst`, `empty`, `one` or `huge` runs on fixture data in the browser only.
- **Before pushing:** run `npx tsc --noEmit`, `npx eslint src` and `npm run build`; all three should be clean.

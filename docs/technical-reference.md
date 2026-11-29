> **Note:** this reference was written for the previous version of the dashboard. Some page names have changed since:
> Needs you → **Tasks**, Overview → **Dashboard**, Work tracker → **Work Tracker**, Idea bank → **Idea Bank**, Columns → **Edit Columns**;
> saved Views were removed. The database functions, rules and settings described here are unchanged.

# OSDI Dashboard (demo)

A demo of the OSDI Dashboard, NASA Goddard OSDI's work tracker. Every work item in it is invented.

- **Dashboard:** https://osdi-dashboard.vercel.app (also on GitHub Pages)
- **Student submission form:** add `#/submit` to the address, or open **Student QR code** in the top bar
  for a QR code to put on a projector.

## How work flows

1. **Intake form.** A proposer (or a student with the QR code) fills in the submission fields. Only Title,
   Description and Work Type are required. TRL appears for technology work and CML for mission concepts and studies.
2. **Intake.** New work items (`Intake Decision = Pending`, stage 1) wait on the **Intake** page, which only the
   OSDI core team sees (Director, Chief Technologist, Chief Architect; set in `CORE_TEAM`). The proposer sees
   "Pending OSDI review" in My work. Pending work items are left out of the dashboard, Work tracker and Archive.
   The database enforces this: a submission must start with `Intake Decision = 'Pending'`.
3. **Decision.** On the work item's page the core team either **accepts & delegates** it to one or more SFAs (it
   moves to stage 2 and appears for those SFAs), or **denies** it straight to the Archive as Rejected or Future
   Potential with a reason. Archived work items have a **Return to Intake** button for the core team.
4. **Evaluation.** Evaluators fill in Strategic Importance (SFA and OSDI priority, push/pull, and the optional
   HITS scorecard), Status and Workflow, and Team and Staffing on the work item's page.

Click any work item in any table (or Tab to a row and press Enter) to open its page, which shows every field and
an **Activity Log** of submissions, edits and intake decisions: who, when, and each field's old and new value.
Each page has its own link, `#/p/<id>`, that can be shared.

### Role checks (in the database)

Every change function checks the person making it (`p_actor`):

| Who | May |
|---|---|
| Core team (Director, Chief Technologist, Chief Architect) | anything, including intake decisions (`decide_intake`, `return_to_intake`) and OSDI Priority |
| SFA managers | edit, advance (`advance_stage`) and send back (`send_back_stage`) work items tagged to their SFAs; not OSDI Priority |
| Proposers | edit their own work items' submission fields while they're Pending |

Gate decisions (Last Gate Decision) are made only at the gate stage in the Workflow section; `update_proposal`
refuses direct changes, as it does for Stage.

**Demo-grade:** `p_actor` comes from the person switcher, so anyone calling the API can claim any name. Real
enforcement needs Supabase Auth: take the person from the signed-in user (`auth.uid()`), not `p_actor`, and put
the same rules in row-level security policies.

### Who can change what (enforced by the database)

- Browsers can only insert new work items, and only as Pending. All other changes go through three functions in
  `schema.sql`, and each one writes the Activity Log in the same transaction:
  - `update_proposal(p_id, p_changes, p_actor)` saves the changed fields and logs them. It can't touch intake fields.
  - `decide_intake(...)` accepts or denies. It refuses if someone else already decided.
  - `return_to_intake(...)` sends an archived work item back for another review.
- Nothing can be deleted, and the Activity Log can't be written to directly.
- `p_actor` is the person picked in the demo's switcher. With real logins it would come from the signed-in user.

## Guided workflow: OSDI's stages

The stages are **OSDI's to define**, on the **Workflow** page (Core Team only, next to Lists). They're stored in the
database (`settings.workflow_def`), so they're the same for everyone on every computer, and each save is a new
version in `workflow_history`. The defaults (`DEFAULT_WORKFLOW` in `config.ts`) come from Dave Richardson's
description of OSDI's generic workflow:

1. **Idea Generation**: the intake decision.
2. **Idea Evaluation**: ends with a decision: Proceed / Future Potential / Rejected.
3. **Concept Development**: the governance path is decided here (PIPR fields only when Goes to PIPR = Yes).
4. **Sanctioning / Approval**: a gate (Approved / Approved with conditions / Deferred / Rejected). Approving
   records the Approved Budget; "Approved with conditions" requires the conditions.
5. **Execution**.
6. **Completion / Delivery**: recording the Outcome finishes the work item.

On the Workflow page the Core Team can rename, describe, reorder, add and remove stages, choose what each ends with
(nothing, a gate, or a Proceed decision), pick each stage's fields (**required** or **suggested**) and the work
types it applies to. Saving relabels work items in renamed or moved stages (logged as "Stage renamed in workflow
update"); removing a stage that still has work items asks where to move them. Stage descriptions show on hover in
the stage tracker, the Workflow section and the Stage column.

- **Nothing is locked.** The Workflow section on a work page lists every stage with ✓ / ● / ○ / N/A and
  "x of y filled" (required fields only; suggested ones are labelled and never hold a work item up).
- **The current stage is open by default** with one clear way forward: Save, Save & advance, or the decision.
- **Advance anyway…** takes a one-line reason and is logged. It's always there except at a decision, which has to
  be made.
- **Earlier gaps** show as amber dots and as links that open the stage and focus the field.
- **The database enforces the order** (`advance_stage`, `send_back_stage`; `update_proposal` refuses direct Stage
  changes) using `wf_rules()`, which combines OSDI's stages with the app's field rules (`settings.workflow_meta`,
  synced by the app). A trigger keeps each work item's Next step and counts current for the Work tracker.
- **Moving from the old ten stages** (`init_workflow`, once): 1→1, 2–3→2, 4–5→3, 6–7→4, 8–9→5, 10→6, each logged.

### Finishing, ranking, queues and editing

- **Finishing:** at the last stage, saving the Outcome finishes the work item (logged). "Not selected" → Rejected
  with Archive Reason "Not selected"; Proposal submitted, Selected, Report delivered, Technology transferred and
  Other → **Completed** ("Other" needs Outcome Notes). The Core Team can **Reopen** a finished work item, with a reason.
- **SFA Priority is a ranking**, 1…n within each SFA (a work item tagged to two SFAs has a rank in each); OSDI ranks
  from those. It's optional: no stage requires it.
  - Ranks are unique per SFA. Setting a rank that's taken inserts the work item there and moves the others down one
    place, after a confirmation ("This moves 4 work items down one place"). Every move is logged.
  - When a work item leaves Active, its places are released and the ones below move up (the database does this).
  - Each SFA manager ranks their own SFA; the Core Team any (`set_sfa_rank`).
  - The work page reads "Ranked #2 of 15 in HITS". On the Work tracker, filtering on Top 3 / Ranked / Not ranked or
    sorting by SFA Priority shows the column in rank order (unranked last). Managers see their SFA's rank; the Core
    Team sees "HITS 2 · ASSET 5" and picks which SFA to sort by.
- **My queue** (first tab for everyone but proposers): Core Team: intake decisions and gates waiting for OSDI
  Priority. SFA managers: Decision needed, Ready to advance, Has missing info.
- **One place to edit:** stage fields show read-only in the section cards, with "Edit in Workflow → stage N".

## Personal settings follow you

Every personal setting is stored in the database (`user_prefs`, keyed by person) so it's the same on any computer
or browser: column order, shown columns, column widths, sort, filters, search, the "All SFAs" and "My work types"
switches, dismissed tips. The browser keeps only a cache that the database's copy replaces on load. (The key becomes
the Supabase Auth user id once sign-in exists.)

- **Columns:** drag a column header left or right (a line shows where it lands), drag its right edge to resize,
  or use **Columns**: drag rows by ⋮⋮, tick to show or hide, ← → for the keyboard, and Reset to default. On the
  Work tracker, Archive, Intake and My work.

## Files & links

Each work item has a **Files & links** section (and the submit forms an optional Attachments step): up to 10 items,
files (.pdf .doc .docx .xls .xlsx, 25 MB each) in a private Supabase Storage bucket, opened through short-lived
signed links, and http(s) links with a title. The proposer adds while Pending; after intake its SFA managers and the
Core Team. Whoever added an item, or the Core Team, can remove it. Proposers see what they added plus anything
shared with them. Every add and remove is logged. Types are checked by extension and content type (browser,
database and bucket) and by the file's first bytes in the browser; checking the bytes on the server would need an
Edge Function. Prototype: upload sample files only.

## After intake: who maintains the proposer's fields

The proposer can edit only while their work item is in Intake. After it's accepted:
- **OSDI keeps these up to date** (SFA managers in scope and the core team; logged like any edit): TRL, CML,
  Capabilities, Skills Needed, Work Type, Sponsor Area / Target, AO or Directed, GSFC Role, Partner Organizations,
  Lead Scientist. These are marked `osdiMaintains` in `config.ts`.
- **Changing the Work Type** warns who gains or loses sight of the work item (the Chief Technologist's and Chief
  Architect's views). If the TRL/CML rule changes, it clears the scale that no longer applies; the log keeps the
  old value.
- **Locked for everyone:** Requested Budget, Requested Start, Requested Delivery, Suggested Budget Source and
  Suggested SFA. The database enforces this. Title and Description also stay as the proposer wrote them.

## Budget and schedule

The proposer **requests**, Concept Development **refines**, and gates **approve** a specific number:

| | Proposer (editable only while in Intake, then locked) | OSDI (SFA managers and core team, in their scope) | Set automatically |
|---|---|---|---|
| Budget | Requested Budget | Working Budget | Approved Budget (+ Approved At Stage) |
| Dates | Requested Start / Requested Delivery | Planned Start / Planned Delivery | |
| Source | Suggested Budget Source | Budget Source | |

- **At intake:** accepting copies Requested → Working/Planned and Suggested → Budget Source (`decide_intake`, logged).
- **At a gate:** setting Last Gate Decision to Approved / Approved with conditions records the current Working
  Budget as the Approved Budget (`update_proposal`, logged). Later changes to the Working Budget leave it alone.
- **Where it shows:**
  - The work page shows Requested | Working | Approved side by side, with the change from requested.
  - The dashboard's "Active working budget" sums Working Budget, or Requested where Working isn't set.
  - Budget Used to Date above Working Budget shows an "Over budget" chip, and the Work tracker has an "Over budget" filter.
- **Value rules**, checked by the app and by the database on every insert and update:
  - money can't be negative
  - delivery can't be before start
  - priorities are whole numbers from 1 (SFA Priority: unique within each SFA)
  - links must be http/https
  - emails must be well formed

## Who sees what

- **Proposers** see their own work items' status, stage, SFAs, last gate decision, archive reason and budget/schedule,
  but not OSDI's internal review data:
  - evaluator notes, conditions, risks
  - the scorecard and priorities, implementation importance, FY27 focus
  - staffing and PIPR fields
  - intake notes and who decided
  - Activity Log entries by others

  Fields marked `internal` in `config.ts` are hidden this way.
- **Submitter Email** (required on the public form) is shown to the core team only.
- **SFA managers** work on their own SFAs' work items: their Dashboard, My queue and editing cover only those
  (the Permissions page sets which SFAs each manages). On the Work tracker and Archive they can switch on **All SFAs**
  themselves to view every SFA's work items; outside their SFAs a work item opens view only, and the database refuses
  their edits.
- **Core team** members (Director, Chief Technologist, Chief Architect) see every work item: Work tracker, Archive,
  work pages and Dashboard counts.
  - For the Chief Technologist and Chief Architect, their work types are a **default focus**: the Work tracker's
    "My work types" toggle starts on for them and each person's choice is saved to their settings.
- **Not real privacy yet:** these rules decide what the screens show. The demo has no logins, so the data itself
  can still be read through the public API. Real privacy needs Supabase Auth plus read policies per role.

## Addresses

Each tab has its own address (`#/dashboard`, `#/intake`, `#/tracker`, `#/archive`, `#/lists`, `#/permissions`,
`#/workflow`, `#/mine`, `#/queue`), so refresh and Back work. A work item is `#/p/<id>`.

## Fields and lists

- Every field is defined once in `src/config.ts` (`FIELDS`): its type, who fills it in, which section of the
  work page it's in, its choices, and when it applies:
  - TRL or CML depends on the work type.
  - FY27 Use Case Focus only appears when HITS is one of the work item's SFAs.
- **Work tracker columns:** the defaults are `TRACKER_COLUMNS`. **Columns** adds any field and reorders the shown ones
  (← →, or drag), saved to each person's settings in the database. Maturity shows "TRL 4", "CML 3" or "—".
- Lists that will grow (sponsor areas, GSFC roles, partners, capabilities, skills, risks, milestones, employees,
  use case foci, budget sources) can be edited on the **Lists** page. Several are placeholders until Goddard
  and Dave send the real ones. Deactivating an option hides it from pickers, but work items that already use it
  keep it, and it can be reactivated.
- **Strategic Score** is the average of Dave's nine 1–5 criteria: green at 4 and up, yellow from 3 to 4,
  red under 3. Postgres stores it so tables can sort by it.

## How it is built

- `src/` is a React + TypeScript app built with Vite. It compiles to static files, so it loads instantly
  from any static host.
- Shared, live data is stored in Supabase (Postgres). `supabase/schema.sql` creates the tables, computed and
  indexed columns, access rules, functions and the live-update feed. The URL and public key come from the
  environment (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`; see **Configuration**). Leave them unset to run with
  per-browser demo data only.
- `prototype/osdi_dashboard.py` is the original Streamlit prototype.

### How data loads (built to scale)

- **The database does the work.** Each screen asks only for what it shows:
  - The dashboard gets about 1 KB of counts from `proposal_stats()`, whether there are 50 or 500,000 work items.
  - Tables fetch 50 rows at a time. Filtering, search and sorting run in Postgres on indexed columns, and
    search uses a trigram index.
  - A work item's page fetches that one work item.
- **Caching:** TanStack Query caches every answer, shows the previous page while the next one loads, and
  prefetches the next page so "Next" is instant.
- **Live updates:** Supabase Realtime tells open screens when anything changes. Only the queries currently on
  screen are fetched again, at most about three times a second however many changes arrive. A screen that
  reconnects after sleeping catches up automatically.
- **Saving:** edits send only the changed fields (`update_proposal()`), so two people editing different sections
  don't overwrite each other.

Measured with 20,050 work items (before the intake fields were added): the dashboard opened in about 1 s with
1.4 KB of data, a table page loaded in about 0.3 s, and thirty simultaneous submissions had 0 failures.

## Run it on your computer

```
npm install
npm run dev
npm run lint     # ESLint: TypeScript and React hooks rules
npm run build    # type-check and build
```

With nothing configured it runs in **demo mode**: the sample data in your browser only, with a "Demo mode: data
stays in this browser" line on every page.

## Configuration

Copy `.env.example` to `.env.local` (never committed) or set the same variables in your host's environment. They
are read at build time; every one is optional.

| Variable | What it does | Default |
|---|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | The Supabase project (API URL and anon key). Local stack: `http://127.0.0.1:54321` and the anon key `npx supabase start` prints | unset = demo mode (in-browser data) |
| `VITE_DEMO_FEATURES` | `true`/`false`: the "viewing as" person switcher, Reset demo data, and in development builds the `?as=` / `?data=` overrides. With `false` none of them is in the build | `true` without a database, `false` with one |
| `VITE_DEFAULT_PERSON` | Who the app opens as when nobody is signed in (a name from `PEOPLE` in `src/config.ts`), for a kiosk or demo screen | demo: `DEFAULT_PERSON`; otherwise nobody |
| `VITE_STUDENT_QR` | `true`/`false`: the Student QR code page (`#/qr`) and its links | `true` |
| `VITE_PUBLIC_URL` | The address the QR code points phones to | the page's own address |

**Sign-in.** `src/identity.ts` is the one place that decides who the current person is; its comment explains how to
connect Supabase Auth, an OIDC provider or a signing-in reverse proxy, and what the database must change (`p_actor`).
With demo features off and no sign-in connected, the app shows a "Sign-in needed" page and no work, unless
`VITE_DEFAULT_PERSON` is set. The student form (`#/submit`) works without signing in.

**No outside calls.** Fonts and icons are bundled; the app talks only to the Supabase project you configure (none in
demo mode). There is no analytics or telemetry.

## Deploying

- GitHub Pages serves the `gh-pages` branch. To update it: `npm run deploy:pages`
- Vercel: `vercel deploy --prod` in this folder.
- After changing `supabase/schema.sql`, run it in the Supabase SQL editor. It's safe to run again:
  - The computed columns are rebuilt only when their definitions change.
  - The table compacts itself if dropped columns pile up. Postgres never reuses them, and a table is capped at
    1,600 columns.

## Note

Anyone with the link can submit and edit demo work items (but not delete them). Don't put real data in it.

## Usability testing

The app has no A/B testing and logs nothing about what people do. With about ten users an in-app experiment can't
produce reliable results, so usability is checked in in-person sessions instead. The earlier A/B feature (removed
2026-11-18) can be recovered from the git tag `ab-testing-archive`.

- **Dev-only tools** (development builds with demo features on): `?data=worst|empty|one|huge` runs the app in the
  browser on worst-case data (break-ui); `?as=<person>` opens the app as that person. Design prototypes live in `prototypes/` (dev server only, never built).

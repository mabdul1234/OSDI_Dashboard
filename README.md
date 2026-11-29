# OSDI Dashboard

A web dashboard that standardizes how NASA Goddard's **Office of Strategic Development and Innovation (OSDI)** takes in,
evaluates, approves and tracks work opportunities: from a new idea at intake, through evaluation, concept development and
sanctioning, to execution and delivery.

Built by the University of Maryland **QUEST Honors Program 490H capstone team** (Fall 2026) as a working prototype for
NASA Goddard OSDI. Every work item in it is invented sample data.

**Live demo:** [osdi-dashboard-iota.vercel.app](https://osdi-dashboard-iota.vercel.app)

![The Dashboard](docs/screenshots/dashboard.png)

> **Prototype.** This is a student-built demonstration, not an official NASA system. The NASA insignia shown in the
> header is used for the OSDI client presentation only; its use is governed by 14 CFR 1221.

---

## What it does

| Page | What it's for |
|---|---|
| **Dashboard** | The portfolio at a glance: work by status, the active working budget, status of work per SFA, and active work by stage. The Core Team also sees how many submissions are waiting for intake. |
| **Tasks** | What needs the signed-in person now, longest waiting first, one table per kind of task: intake and gate decisions for the Core Team; decisions, work ready to advance, and work with missing information for SFA managers. |
| **Work Tracker** | Every active work item in one table: quick search, filters, custom filters and columns per person, and **New Item**. |
| **Archive** | Closed work: completed, rejected, and future potential. |
| **Idea Bank** | Work parked as Future Potential, ready to be brought back to intake. |
| **Work item page** | Everything about one work item: a Missing Info banner, an Overview with its key facts, the guided **Workflow**, Scope and Budget, Strategic Importance (SFA ranking, HITS scorecard), Status and Outcome, Team and Staffing, Intake, Files & Links, and a full Activity Log. |
| **Submit Work** | A public form (no sign-in) that anyone can open from the **Student QR Code** page, for live demos or real submissions. |
| **Settings** | For the Core Team: the **Workflow** (OSDI's stages and what each requires), **Lists** (dropdown options), and **People & Access** (which SFAs each manager manages). |

![A work item's Workflow](docs/screenshots/workflow.png)

### The workflow

Work moves through OSDI's six default stages, which the Core Team can rename, reorder and change on the Workflow page:

1. **Idea Generation**: the intake decision (accept into one or more SFAs, or deny)
2. **Idea Evaluation**: ends with a decision (Proceed, Future Potential or Rejected)
3. **Concept Development**: budget, schedule, team, risks and governance path
4. **Sanctioning / Approval**: a gate decision by the Core Team, which records the approved budget
5. **Execution**
6. **Completion / Delivery**: recording the outcome finishes the work item

Each stage lists the fields it needs. Nothing is locked: a stage can be completed later, and "Advance Anyway" (with a
logged reason) is always available except at a decision.

### Who sees what

| Role | People | Sees | Can change |
|---|---|---|---|
| **OSDI Director** | Dr. Joe Hill Kittle | Everything | Everything, including intake and gate decisions, Settings and People & Access |
| **Core Team** | Chief Technologist, Chief Architect | All work (starting on their own work types) | Intake and gate decisions, OSDI Priority, the Workflow |
| **SFA Managers** | HITS, TRaHP, ASSET | Their SFA's work; other SFAs view-only with **All SFAs** | Their SFA's work items and SFA ranking |
| **Proposers** | Anyone who submits | Their own submissions | Their submission, until intake |

> In the prototype, the person menu (top right) switches who you are viewing as. A real deployment connects NASA
> sign-in instead; see the Implementation Guide.

### Themes

Seven color themes, chosen per person under their name (top right → **Appearance**): Deep Space (default), NASA Classic,
Paper, Graphite, Steel Blue, Slate & Cyan, and Midnight (dark mode).

![Themes](docs/screenshots/themes.png)

---

## How it's built

| Part | Technology |
|---|---|
| Web app | [React 18](https://react.dev) + TypeScript, built with [Vite](https://vitejs.dev) |
| Design | [NASA Horizon Design System](https://nasa.github.io/hds-core/) (on the U.S. Web Design System) |
| Database | [Supabase](https://supabase.com) (PostgreSQL), with live updates (Realtime) and file storage |
| Hosting | [Vercel](https://vercel.com) (any static web host works) |

Without a database configured, the app runs in **demo mode**: the sample data lives in each visitor's browser and
nothing is shared.

### Project structure

```
├── src/
│   ├── config.ts             ★ Settings: SFAs, people and roles, fields, lists, stages, columns, quick-info boxes
│   ├── App.tsx               Header, side menu, person menu and page switching
│   ├── routes.ts             Page addresses and the menu
│   ├── pages/                Dashboard, Tasks, Work Tracker, Archive, Idea Bank, Settings pages
│   ├── work-item/            A work item's page: stage tracker, sections, workflow, activity log
│   ├── components/           Shared pieces: fields, tables, filters, icons, messages
│   ├── store/                Data: live (Supabase) and demo backends, queries, saved preferences
│   ├── styles/               The app's CSS, in cascade order
│   ├── palettes/             The seven color themes
│   ├── logic.ts              Permission rules, form checks, formatting
│   ├── workflow-rules.ts     Which stages apply and what each still needs
│   ├── identity.ts           Who is signed in: where real sign-in plugs in
│   ├── public-pages.tsx      Submit Work form and Student QR Code page
│   └── seed.json             The 55 invented sample work items
├── supabase/schema.sql       The database: tables, rules, functions, live updates, file storage
├── public/brand/             The NASA logo
├── prototype/                v0.1: the original Python (Streamlit) prototype
├── docs/                     Technical reference and screenshots
├── .env.example              Deployment settings
└── vercel.json               Vercel build settings
```

---

## Run it on your computer

Requires [Node.js](https://nodejs.org) 20 or later.

```bash
npm install
npm run dev        # opens at http://localhost:5173 in demo mode
npm run build      # type-check and build the site into dist/
npm run lint       # check the code
```

## Configuration

Copy `.env.example` to `.env.local` (never committed), or set the same names in Vercel's **Environment Variables**.

| Variable | What it does |
|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | The Supabase project's API URL and public (anon) key. Leave both empty for demo mode. |
| `VITE_DEMO_FEATURES` | `true` keeps the "viewing as" switcher and **Reset Demo Data** (needed for the demo). |
| `VITE_STUDENT_QR` | `true`/`false`: the Student QR Code page. |
| `VITE_PUBLIC_URL` | The address the QR code points to (defaults to the site's own address). |

## Deploy

1. **Database:** create a Supabase project, open **SQL Editor**, paste in `supabase/schema.sql` and run it.
2. **Website:** import this repository into Vercel and add the variables above (`VITE_SUPABASE_URL`,
   `VITE_SUPABASE_ANON_KEY`, `VITE_DEMO_FEATURES=true`). Vercel rebuilds the site on every push.
3. **Sample data:** open the site as the Director, then **Settings (gear) → Reset Demo Data**.

## Documentation

- [Technical reference](docs/technical-reference.md): architecture, data flow, database functions, roles and how to change things

## Versions

| Version | What |
|---|---|
| **v1.0** | The web dashboard (this README) |
| **v0.1** | The original Python/Streamlit prototype, kept in [`prototype/`](prototype/) |

## Credits

UMD QUEST Honors Program 490H capstone team, for NASA Goddard OSDI (Fall 2026). Original Python prototype by
[@mabdul1234](https://github.com/mabdul1234); web version built from
[@Raghav-Chakravarthy](https://github.com/Raghav-Chakravarthy)'s React rebuild.

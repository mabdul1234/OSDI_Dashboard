// MAIN APP - the header, the side menu, the toasts, and which page to show.
import { FocusEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { APP_TITLE, PEOPLE, PROTOTYPE_TAG } from "./config";
import { Icon, ListsContext, Logo, proposalHref } from "./components";
import { Proposal, defaultLists, isCoreTeam, isProposer } from "./logic";
import {
  Archive, Dashboard, Flash, FlashKind, IdeaBank, UndoNote, IntakePage, ListsPage, MyProposals, Permissions, Portfolio, QueuePage, queueCount, queueQueryFor,
} from "./pages";
import { ProposalPage } from "./proposal-page";
import { WorkflowPage } from "./workflow-page";
import { DATA_KINDS } from "./dev/worst-case";
import { QrPage, SignedOutPage, SubmitPage } from "./public-pages";
import { inertWhile, useFlip, usePresence } from "./motion";
import { REDIRECTS, ROUTES, SETTINGS, hasGear, menuFor, menuRouteOf, routesFor } from "./routes";
import { useCurrentPerson } from "./identity";
import { APPEARANCE_PREF, PALETTES, applyPalette, paletteOf } from "./appearance";
import { DEMO_FEATURES, STUDENT_QR } from "./flags";
import {
  DEV_DATA, SAMPLE_COUNT, isLive, resetDemo, useAccess, useLists, useLiveUpdates, usePref, useQueue, useWorkflowDef, useWorkflowSync,
} from "./store";

function useHashRoute(): string {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const onChange = () => setHash(location.hash);
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return hash.replace(/^#\/?/, "");
}

export default function App() {
  const route = useHashRoute();
  const lists = useLists();
  useWorkflowSync(); // the database's field rules follow config.ts; OSDI's stages are stored the first time
  // OSDI's stages (from the database, live): every screen below uses them once they've arrived
  const workflow = useWorkflowDef();
  const ready = workflow.data !== undefined || !!workflow.error;
  const content = route === "submit" ? <SubmitPage /> : STUDENT_QR && route === "qr" ? <QrPage />
    : ready ? <Main route={route} /> : <p className="caption boot">Loading…</p>;
  return <ListsContext.Provider value={lists.data?.active ?? defaultLists()}>{content}</ListsContext.Provider>;
}

function Main({ route }: { route: string }) {
  // Who is using the app: src/identity.ts (where real sign-in plugs in). switchTo is the demo's "viewing as" switcher.
  const { person, switchTo } = useCurrentPerson();
  if (!person) return <SignedOutPage />;
  return <Shell route={route} person={person} setPerson={switchTo} />;
}

/** "Joe": the first name (or the team's name), for the header's person button. */
function firstName(name: string) {
  return /Team$/.test(name) ? name : name.replace(/^(Dr\.|Mr\.|Ms\.|Mrs\.)\s+/, "").split(/\s+/)[0];
}

const go = (route: string) => { location.hash = `#/${route}`; };

/** Focus a heading that may still be loading (tries for about three seconds). */
function focusWhenThere(selector: string) {
  let tries = 0;
  let frame = 0;
  const attempt = () => {
    const el = document.querySelector<HTMLElement>(selector);
    if (el) { el.tabIndex = -1; el.focus({ preventScroll: true }); }
    else if (tries++ < 180) frame = requestAnimationFrame(attempt);
  };
  frame = requestAnimationFrame(attempt);
  return () => cancelAnimationFrame(frame);
}

/** A note in the toast stack: a save's message, or the arrival of a new proposal (Core Team). `count`: identical
 * notes in a row collapse into one. */
interface ToastItem { id: number; kind: FlashKind | "arrival"; message?: string; proposal?: Proposal; count: number; undo?: UndoNote }
const TOAST_MS = 5000;     // a save's note closes itself after 5 s (errors stay until closed)
const UNDO_MS = 8000;      // a note with Undo stays a little longer
const ARRIVAL_MS = 7000;   // the arrival note, as before
const MAX_TOASTS = 3;      // ok and warn notes beyond this make room; errors are never dropped

/** Add a note on top: an identical one collapses into it (with a count), and the oldest ok/warn notes make room. */
function addToast(all: ToastItem[], t: ToastItem): ToastItem[] {
  const same = t.message && !t.undo ? all.find((x) => x.kind === t.kind && x.message === t.message && !x.undo) : undefined;
  let list = [{ ...t, count: (same?.count ?? 0) + 1 }, ...all.filter((x) => x !== same)];
  while (list.length > MAX_TOASTS) {
    const oldest = list.map((x) => x.kind !== "error" && !x.undo).lastIndexOf(true);   // errors and Undo notes stay
    if (oldest < 0) break;
    list = list.filter((_, i) => i !== oldest);
  }
  return list;
}
const toastWords = (t: ToastItem) => (t.proposal
  ? `New work in Intake: “${String(t.proposal.Title)}” from ${String(t.proposal["Principal Investigator"])}`
  : (t.message ?? "") + (t.count > 1 ? ` (${t.count} times)` : "") + (t.undo ? " Undo is in the notification." : ""));

/** Undo and commit, each at most once and never both (the note may close several ways at once). */
function once(n: UndoNote): UndoNote {
  let done = false;
  return {
    focus: n.focus, label: n.label,
    undo: () => { if (done) return; done = true; n.undo(); },
    commit: () => { if (done) return; done = true; n.commit?.(); },
  };
}
/** Deferred work that hasn't run yet: it runs if the page is left or reloaded before its note goes */
const pendingCommits = new Set<UndoNote>();
if (typeof window !== "undefined") window.addEventListener("pagehide", () => { for (const n of pendingCommits) n.commit?.(); });

function Shell({ route, person, setPerson }: { route: string; person: string; setPerson: ((p: string) => void) | null }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuToggle = useRef<HTMLButtonElement>(null);
  const sideNav = useRef<HTMLElement>(null);
  // The phone menu closes on a tap outside it, like the header menus
  useEffect(() => {
    if (!menuOpen) return;
    const outside = (e: MouseEvent) => { if (!sideNav.current?.contains(e.target as Node)) setMenuOpen(false); };
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, [menuOpen]);
  const allowed = routesFor(person);
  const menu = menuFor(person);
  const openId = /^p\/(\d+)$/.exec(route)?.[1];
  // Old addresses go to their new home; a blank, unknown or not-allowed one goes to this person's first page.
  // A proposal (#/p/12) opens over the last list page.
  const target = REDIRECTS[route] ?? route;
  const [lastRoute, setLastRoute] = useState(menu[0].route);
  const current = allowed.includes(target) ? target : openId && allowed.includes(lastRoute) ? lastRoute : menu[0].route;
  const access = useAccess();
  const queue = useQueue(queueQueryFor(person, access.data));
  const waiting = queueCount(queue.data);

  // Appearance: this person's colour theme, a personal setting (so it follows them to any computer)
  const [appearance, setAppearance] = usePref<unknown>(person, APPEARANCE_PREF, null);
  // the choice shows at once, before the settings cache has passed it back (then the saved value takes over)
  const [picked, setPicked] = useState<{ person: string; key: string } | null>(null);
  useEffect(() => { setPicked(null); }, [appearance]);
  const palette = picked?.person === person ? picked.key : paletteOf(appearance);
  useEffect(() => { applyPalette(palette); }, [palette]);
  const choosePalette = (key: string) => { setPicked({ person, key }); setAppearance(key); };

  // Keep the address in step (replacing the entry, so Back isn't trapped)
  useEffect(() => {
    if (!openId && route !== current) {
      history.replaceState(null, "", `#/${current}`);
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    }
    if (current !== lastRoute) setLastRoute(current);
  }, [route, current, openId, lastRoute]);

  // Opening a proposal keeps the list page (its filters and page number) underneath; going back restores the scroll
  const listScroll = useRef(0);
  const openedFromList = useRef(false);
  const previousRoute = useRef(route);
  useEffect(() => {
    if (openId) openedFromList.current = !/^p\//.test(previousRoute.current) || openedFromList.current;
    previousRoute.current = route;
  }, [route, openId]);
  useEffect(() => {
    if (openId) window.scrollTo(0, 0);
    else window.scrollTo(0, listScroll.current);
  }, [openId]);
  // Focus: opening a proposal moves focus to its title; going back returns it to the row it was opened from
  const openedFrom = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (openId) {
      wasOpen.current = true;
      const from = document.activeElement as HTMLElement | null;
      if (from && from !== document.body && from.closest(".page-enter")) openedFrom.current = from;
      return focusWhenThere("#main-content > .proposal-page h1, #main-content > h1");
    }
    if (!wasOpen.current) return;   // the first page shown keeps focus where the browser put it
    wasOpen.current = false;
    const row = openedFrom.current;
    openedFrom.current = null;
    // no row to go back to (a deep link, or the person changed meanwhile): the page's heading
    if (!row?.isConnected) return focusWhenThere("#main-content .page-enter h1");
    const frame = requestAnimationFrame(() => row.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [openId]);
  // Back to the list: the browser's own Back if we came from it (keeps its place), otherwise to the list's address
  const closeProposal = () => {
    if (openedFromList.current) history.back();
    else go(current);
  };

  // Where am I: the tab title names the page (a proposal page names itself), and on a page change focus moves to
  // the new page's heading so screen readers announce it (not when the change came from the person menu, which keeps
  // focus on its own button)
  const name = ROUTES[current].name;
  useEffect(() => { if (!openId) document.title = `${name} · ${APP_TITLE}`; }, [name, openId]);
  const pageKey = person + (current === "mine/new" ? "mine" : current);
  const shownPage = useRef(pageKey);   // the page first shown keeps focus where the browser put it
  const keepFocus = useRef(false);
  useEffect(() => {
    if (openId || shownPage.current === pageKey) return;
    shownPage.current = pageKey;
    if (keepFocus.current) { keepFocus.current = false; return; }
    return focusWhenThere("#main-content .page-enter h1");
  }, [pageKey, openId]);
  // Side-menu clicks don't animate; other page changes fade in
  const menuNav = useRef<string | null>(null);
  const quietEntry = menuNav.current === current;

  // Toasts: every save, warning and error, and (Core Team) each new submission. Newest on top. Screen readers hear
  // them through two regions that are always there (a polite one, and an alert one for errors).
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [said, setSaid] = useState({ polite: "", alert: "" });
  const nextToast = useRef(0);
  // Notes that arrive in the same update are announced together, so none is lost
  const unsaid = useRef<ToastItem[]>([]);
  const push = (t: Omit<ToastItem, "id" | "count">) => {
    const item = { ...t, id: ++nextToast.current, count: 1 };
    unsaid.current.push(item);
    setToasts((all) => addToast(all, item));
  };
  useEffect(() => {
    if (!unsaid.current.length) return;
    const batch = unsaid.current;
    unsaid.current = [];
    const words = (items: ToastItem[]) => items.map((i) => toastWords(toasts.find((t) => t.id === i.id) ?? i)).join(" ");
    const errors = batch.filter((i) => i.kind === "error");
    const others = batch.filter((i) => i.kind !== "error");
    setSaid((s) => ({ alert: errors.length ? words(errors) : s.alert, polite: others.length ? words(others) : s.polite }));
  }, [toasts]);
  // When a note leaves, the others slide to their new places (FLIP, --t-list) instead of jumping
  const stack = useFlip<HTMLElement>(toasts.map((t) => t.id).join());
  const flash: Flash = (message, kind = "ok", undo) => {
    const note = undo ? once(undo) : undefined;
    if (note) {
      pendingCommits.add(note);
      const { undo: u, commit: c } = note;
      note.undo = () => { pendingCommits.delete(note); u(); };
      note.commit = () => { pendingCommits.delete(note); c?.(); };
    }
    push({ kind, message, undo: note });
  };
  const dropToast = useCallback((id: number) => setToasts((all) => all.filter((t) => t.id !== id)), []);
  const personRef = useRef(person);
  personRef.current = person;
  useLiveUpdates((p) => { if (isCoreTeam(personRef.current)) push({ kind: "arrival", proposal: p }); });

  function choosePerson(name: string) {
    if (!setPerson) return;
    keepFocus.current = true;
    setPerson(name);
    for (const t of toasts) t.undo?.commit?.();   // a removal waiting on its Undo note happens now
    setToasts([]);   // changing person clears the stack; changing page doesn't
    setSaid({ polite: "", alert: "" });
    const first = menuFor(name)[0].route;
    setLastRoute(first);
    if (!openId) go(first);
  }
  function choose(r: string) {
    setMenuOpen(false);
    listScroll.current = 0;
    menuNav.current = r;
    go(r);
  }
  // Reset demo data (gear): a demo-only feature (VITE_DEMO_FEATURES), so a build without it doesn't contain it
  const reset = DEMO_FEATURES ? async () => {
    if (isLive && !confirm("Reset the demo for everyone? Every change, list edit and submitted work item will be removed.")) return;
    try {
      await resetDemo();
      flash(`Demo data reset to the ${SAMPLE_COUNT} sample work items.`);
    } catch (e) {
      flash("Couldn't reset: " + (e instanceof Error ? e.message : String(e)), "error");
    }
  } : null;

  const props = { person, flash };
  const here = menuRouteOf(current);
  const proposer = isProposer(person);
  const parent = openId ? menuRouteOf(lastRoute) : null;
  // The count reads the same everywhere: "Tasks, 14 waiting" (not a bare number)
  const count = waiting > 0 && (
    <span className="badge usa-tag queue"><span className="sr-only">, </span>{waiting}<span className="sr-only"> waiting</span></span>
  );
  // On the phone's menu button it sits beside the current page's name, so it says whose count it is: "14 need you"
  const toggleCount = waiting > 0 && (
    <span className="badge usa-tag queue"><span className="sr-only">, </span>{waiting} {waiting === 1 ? "task" : "tasks"}</span>
  );
  return (
    <>
      {/* A button, not a link: the address bar holds the page (#/portfolio), so a #main link would change the page */}
      <button type="button" className="skip-link usa-button usa-button--unstyled" onClick={() => document.getElementById("main-content")?.focus()}>
        Skip to main content
      </button>
      <header className="top-bar usa-header">
        <p className="top-title"><Logo /><span className="title-long">{APP_TITLE}</span><span className="title-short">OSDI</span>
          {PROTOTYPE_TAG && <span className="proto-tag">Prototype</span>}</p>
        <div className="demo-bar">
          {proposer && (
            <a className="btn usa-button on-dark header-submit" href="#/mine/new" aria-label="Submit Work">
              <Icon name="add" /> <span className="header-submit-text">Submit Work</span>
            </a>
          )}
          {hasGear(person) && <Gear allowed={allowed} current={openId ? null : current} onReset={reset} onPick={choose} />}
          <PersonMenu person={person} onPerson={DEMO_FEATURES && setPerson ? choosePerson : null} palette={palette} onPalette={choosePalette} />
        </div>
      </header>
      <nav ref={sideNav} className={"sidebar" + (menuOpen ? " open" : "") + (menu.length === 1 ? " single" : "")} aria-label="Pages"
        onKeyDown={(e) => { if (e.key === "Escape" && menuOpen) { setMenuOpen(false); menuToggle.current?.focus(); } }}
        onBlur={(e) => { const to = e.relatedTarget as Node | null; if (menuOpen && to && !e.currentTarget.contains(to)) setMenuOpen(false); }}>
        {/* phones: the pages fold behind one menu button that names where you are and what needs you */}
        <button ref={menuToggle} type="button" className="btn usa-button usa-button--outline menu-toggle" aria-expanded={menuOpen}
          onClick={() => setMenuOpen(!menuOpen)}>
          <span>{openId ? `Work ${openId}` : name}{!proposer && toggleCount}</span> <Icon name="chevron" size={16} />
        </button>
        <ul className="usa-sidenav">
          {menu.map((m) => {
            const on = m.route === here && !openId;
            const isParent = m.route === parent;
            return (
              <li key={m.route} className="usa-sidenav__item">
                <a href={`#/${m.route}`} className={"menu-item" + (on ? " on usa-current" : isParent ? " parent" : "")}
                  aria-current={on ? "page" : isParent ? "true" : undefined}
                  onClick={(e) => { e.preventDefault(); choose(m.route); }}>
                  <Icon name={m.icon} /> {m.label}
                  {m.route === "tasks" && count}
                </a>
              </li>
            );
          })}
        </ul>
        <div className="sidebar-foot">
          {STUDENT_QR && !hasGear(person) && <a className="sidebar-link" href="#/qr"><Icon name="qr" size={16} /> Student QR Code</a>}
          {isLive && <div className="live-note"><span className="live-dot">Live updates</span></div>}
        </div>
      </nav>
      <main id="main-content" tabIndex={-1} className="main" onClickCapture={() => { if (!openId) listScroll.current = window.scrollY; }}>
        {/* No database configured (or a dev fixture): say so on every page, phones included. Always there, never
            dismissed, so nobody mistakes this copy for the shared one. */}
        {!isLive && <p role="status" className="demo-banner"><span className="demo-dot">Demo mode:</span> data stays in this browser</p>}
        <div key={pageKey} className="page-enter" data-quiet={quietEntry ? "" : undefined} hidden={!!openId}>
          {here === "tasks" && (current === "tasks/intake-table"
            ? <IntakePage {...props} title="Intake Decisions"
                back={<a className="back-link" href="#/tasks"><Icon name="back" size={16} /> Tasks</a>} />
            : <QueuePage {...props} />)}
          {current === "dashboard" && <Dashboard {...props} title="Dashboard Overview" />}
          {here === "portfolio" && <Portfolio {...props} segment={current.split("/")[1] ?? "active"} />}
          {current === "archive" && <Archive {...props} />}
          {current === "ideas" && <IdeaBank {...props} />}
          {current === "settings/workflow" && <WorkflowPage {...props} />}
          {current === "settings/lists" && <ListsPage {...props} title="Lists" />}
          {current === "settings/people" && <Permissions {...props} title="People & Access" />}
          {here === "mine" && <MyProposals {...props} title="My Work" formOpen={current === "mine/new"}
            setFormOpen={(open) => go(open ? "mine/new" : "mine")} />}
        </div>
        {openId && <ProposalPage key={openId} id={Number(openId)} {...props} onBack={closeProposal} backLabel={name} />}
      </main>
      {DEMO_FEATURES && import.meta.env.DEV && DEV_DATA !== null && <DataToggle />}
      <div className="sr-only" aria-live="polite" aria-atomic="true">{said.polite}</div>
      <div className="sr-only" role="alert" aria-atomic="true">{said.alert}</div>
      <section ref={stack} className="toast-stack" aria-label="Notifications">
        {toasts.map((t) => <Toast key={t.id} item={t} onGone={dropToast} />)}
      </section>
    </>
  );
}

/** One toast. It closes itself (5 s; the arrival note 7 s) unless it's an error, and waits while hovered or focused.
 * Long notes show four lines and a "Show more". */
function Toast({ item, onGone }: { item: ToastItem; onGone: (id: number) => void }) {
  const [open, setOpen] = useState(true);
  const [held, setHeld] = useState(false);
  const [more, setMore] = useState<"no" | "can" | "shown">("no");
  const text = useRef<HTMLDivElement>(null);
  const presence = usePresence<HTMLDivElement>(open);
  const ms = item.kind === "error" ? null : item.kind === "arrival" ? ARRIVAL_MS : item.undo ? UNDO_MS : TOAST_MS;
  const box = useRef<HTMLDivElement | null>(null);
  const undoButton = useRef<HTMLButtonElement>(null);
  /** The note goes: without Undo its deferred work runs now. If focus was inside, it goes back to the page's main area. */
  const close = useCallback(() => {
    item.undo?.commit?.();
    if (box.current?.contains(document.activeElement)) document.getElementById("main-content")?.focus({ preventScroll: true });
    setOpen(false);
  }, [item.undo]);
  useEffect(() => {
    if (!open || held || ms === null) return;
    const timer = setTimeout(close, ms);
    return () => clearTimeout(timer);
  }, [open, held, ms, close]);
  useEffect(() => { if (item.undo?.focus) undoButton.current?.focus(); }, [item.undo]);
  useLayoutEffect(() => {
    const el = text.current;
    if (el && more === "no" && el.scrollHeight > el.clientHeight + 1) setMore("can");
  }, [more]);
  const { mounted } = presence;
  useEffect(() => { if (!mounted) onGone(item.id); }, [mounted, item.id, onGone]);
  if (!mounted) return null;
  const kind = item.kind === "arrival" ? "ok" : item.kind;
  const p = item.proposal;
  return (
    <div ref={(el) => { box.current = el; (presence.ref as React.MutableRefObject<HTMLDivElement | null>).current = el; }}
      className={`toast toast-${kind}` + (p ? " toast-arrival" : ` msg-${kind}`)}
      data-flip={item.id} data-state={presence.state} {...inertWhile(presence.closing)}
      onKeyDown={(e) => { if (e.key === "Escape" && item.undo) { e.stopPropagation(); close(); } }}
      onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setHeld(false); }}>
      {!p && <Icon name={kind === "ok" ? "check" : kind === "warn" ? "warning" : "error"} />}
      <div className="toast-text">
        {p ? (
          <a href={proposalHref(p.ID)} onClick={() => setOpen(false)}>
            <b>New work in Intake</b> “{String(p.Title)}” from {String(p["Principal Investigator"])}
          </a>
        ) : (
          <>
            <div ref={text} className="toast-message" data-clamped={more === "shown" ? undefined : ""}>
              {item.message}{item.count > 1 && <span className="toast-count"> ×{item.count}</span>}
            </div>
            {item.undo && (
              <button type="button" ref={undoButton} className="btn-tertiary usa-button usa-button--unstyled toast-undo"
                onClick={() => { item.undo!.undo(); setOpen(false); }}>{item.undo.label ?? "Undo"}</button>
            )}
            {more !== "no" && (
              <button type="button" className="btn-tertiary usa-button usa-button--unstyled toast-more" aria-expanded={more === "shown"}
                onClick={() => setMore(more === "shown" ? "can" : "shown")}>{more === "shown" ? "Show less" : "Show more"}</button>
            )}
          </>
        )}
      </div>
      <button type="button" className="icon-btn toast-close" aria-label="Close" title="Close" onClick={close}>
        <Icon name="close" size={16} />
      </button>
    </div>
  );
}

/** A header popover (the gear, the person menu): opens below its button, closes on Escape (focus back to the button),
 * on a click outside or when Tab moves focus out of it, and fades out (motion.css, .popover-panel). */
function useHeaderPopover() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const presence = usePresence<HTMLDivElement>(open);
  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); button.current?.focus(); } };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", outside); document.removeEventListener("keydown", esc); };
  }, [open]);
  const onBlur = (e: FocusEvent) => {
    const to = e.relatedTarget as Node | null;
    if (to && !box.current?.contains(to)) setOpen(false);
  };
  const close = (refocus: boolean) => { setOpen(false); if (refocus) button.current?.focus(); };
  return { open, setOpen, box, button, presence, onBlur, close };
}

/** The gear: Settings for the Core Team. Lists and People & access only for the Director (via pagesFor). Reset demo
 * data comes last, in its own group. */
function Gear({ allowed, current, onReset, onPick }: {
  allowed: string[]; current: string | null; onReset: (() => void) | null; onPick: (route: string) => void;
}) {
  const { open, setOpen, box, button, presence, onBlur } = useHeaderPopover();
  const pick = (r: string) => { setOpen(false); onPick(r); };
  return (
    <div className="popover gear" ref={box} onBlur={onBlur}>
      <button ref={button} type="button" className={"btn usa-button on-dark icon-only gear-btn" + (current?.startsWith("settings/") ? " on" : "")}
        aria-expanded={open} aria-controls="settings-menu" aria-label="Settings" title="Settings" onClick={() => setOpen(!open)}>
        <Icon name="settings" size={20} />
      </button>
      {presence.mounted && (
        <div ref={presence.ref} id="settings-menu" className="popover-panel right gear-panel" data-state={presence.state} {...inertWhile(presence.closing)}>
          <p className="menu-head">Settings</p>
          <ul className="gear-list">
            {SETTINGS.filter((s) => allowed.includes(s.route)).map((s) => (
              <li key={s.route}>
                <a className="gear-item" href={`#/${s.route}`} aria-current={current === s.route ? "page" : undefined}
                  onClick={(e) => { e.preventDefault(); pick(s.route); }}>
                  <Icon name={s.icon} /> {s.label}
                </a>
              </li>
            ))}
          </ul>
          {STUDENT_QR && (
            <ul className="gear-list gear-more">
              <li><a className="gear-item" href="#/qr" onClick={() => setOpen(false)}><Icon name="qr" /> Student QR Code</a></li>
            </ul>
          )}
          {DEMO_FEATURES && onReset && (
            <ul className="gear-list gear-more">
              <li><button type="button" className="gear-item" onClick={() => { setOpen(false); onReset(); }}><Icon name="restart" /> Reset Demo Data</button></li>
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** The person's menu: who you're viewing as (the demo switcher, only with demo features on). A person is a button, so moving through the list with the keyboard doesn't switch person; choosing
 * one closes the menu. */
function PersonMenu({ person, onPerson, palette, onPalette }: {
  person: string; onPerson: ((name: string) => void) | null; palette: string; onPalette: (key: string) => void;
}) {
  const { open, setOpen, box, button, presence, onBlur, close } = useHeaderPopover();
  const title = PEOPLE[person]?.title ?? "";
  const switcher = DEMO_FEATURES && onPerson;
  return (
    <div className="popover person-menu" ref={box} onBlur={onBlur}>
      <button ref={button} type="button" className="btn usa-button on-dark person-btn" aria-expanded={open} aria-controls="person-menu"
        onClick={() => setOpen(!open)}>
        <span className="person-label">{firstName(person)}<span className="person-role"><span aria-hidden="true"> · </span>
          <span className="sr-only">, </span>{title}</span></span>
        <span className="sr-only">{switcher ? " — viewing as and appearance" : " — appearance"}</span>
        <Icon name="chevron" size={16} />
      </button>
      {presence.mounted && (
        <div ref={presence.ref} id="person-menu" className="popover-panel right person-panel" data-state={presence.state} {...inertWhile(presence.closing)}>
          {switcher && (
            <>
              <p className="menu-head" id="viewing-as">Demo · Viewing As</p>
              <ul className="person-list" aria-labelledby="viewing-as">
                {Object.entries(PEOPLE).map(([name, info]) => (
                  <li key={name}>
                    <button type="button" className="person-option" data-person={name} aria-pressed={name === person}
                      onClick={() => { close(true); if (name !== person) onPerson!(name); }}>
                      <span className="person-option-name">{name}</span> <span className="person-option-role">{info.title}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          <fieldset className="appearance">
            <legend className="menu-head">Appearance</legend>
            {PALETTES.map((p) => (
              <label key={p.key} className="appearance-option">
                <input type="radio" name="appearance" value={p.key} checked={palette === p.key} onChange={() => onPalette(p.key)} />
                <span className={`theme-swatch theme-${p.key}`} aria-hidden="true" />
                {p.name}{p.key === "space" && <span className="caption">(default)</span>}
              </label>
            ))}
          </fieldset>
        </div>
      )}
    </div>
  );
}

/** DEV ONLY (break-ui), demo features only: switch the data the app runs on. Plain chrome, not part of the design
 * under test. */
function DataToggle() {
  const pick = (kind: string) => {
    const u = new URL(location.href);
    u.searchParams.set("data", kind);
    location.assign(u.toString());
  };
  return (
    <nav className="data-toggle" aria-label="Test data (development only)">
      {DATA_KINDS.map(([kind, label]) => (
        <button key={kind} type="button" aria-pressed={DEV_DATA === kind} onClick={() => pick(kind)}>{label}</button>
      ))}
    </nav>
  );
}

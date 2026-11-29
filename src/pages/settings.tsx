// SETTINGS (Core Team, in the gear menu): People & Access (which SFAs each manager manages) and Lists (dropdown options).
// Settings → Workflow is in workflow-settings.tsx.
import { useState } from "react";
import { DEFAULT_LISTS, ListName, PEOPLE, SFAS } from "../config";
import { Bubble, Icon, Message, Pills } from "../components";
import { FlipList } from "../motion";
import { Access, isCoreTeam, visibilityFor } from "../logic";
import { NOT_SET, NOT_SET_REFUSED, saveAccess, saveList, useAccess, useLists, useVisibleCount } from "../store";
import { LoadError, PageProps } from "./shared";

// --- Permissions --------------------------------------------------------------

function VisibleCount({ person, access }: { person: string; access: Access }) {
  const count = useVisibleCount(visibilityFor(person, access));
  return <div className="perm-name">{count.data?.toLocaleString() ?? "…"}</div>;
}

export function Permissions({ title = "Permissions" }: PageProps & { title?: string }) {
  const access = useAccess();
  const [problem, setProblem] = useState<string | null>(null);
  if (!access.data) return <><h1>{title}</h1><LoadError error={access.error} /></>;
  const current = access.data;
  async function change(name: string, sfas: string[]) {
    try {
      await saveAccess(current, name, SFAS.filter((s) => sfas.includes(s)));
      setProblem(null);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <>
      <h1>{title}</h1>
      {problem && <Message kind="error">{problem}</Message>}
      <div className="perm-grid">
        <div className="perm-head">Person</div><div className="perm-head">Role</div>
        <div className="perm-head">Manages (SFAs)</div><div className="perm-head">Work Managed</div>
        {Object.entries(PEOPLE).map(([name, info]) => (
          <div key={name} className="perm-row">
            <div className="perm-name">{name}{isCoreTeam(name) && <div className="perm-note">OSDI Core Team</div>}</div>
            <div className="perm-role">{info.title}</div>
            <div>
              {info.sees === "all" || isCoreTeam(name) ? (
                <>
                  {SFAS.map((s) => <Bubble key={s} field="SFA" value={s} />)}
                  <div className="perm-note">All work</div>
                </>
              ) : info.sees === "own" ? (
                <Bubble field="" value="Own work only" />
              ) : (
                <>
                  <Pills field="SFA" options={SFAS} picked={current[name] ?? []} onChange={(v) => change(name, v)} />
                  {info.sees["Work Type"] && <div className="perm-note">Work types: {info.sees["Work Type"].join(", ")}</div>}
                </>
              )}
            </div>
            <VisibleCount person={name} access={current} />
          </div>
        ))}
      </div>
    </>
  );
}

// --- Lists (dropdown options people can add to) -------------------------------

export function ListsPage({ flash, title = "Lists" }: PageProps & { title?: string }) {
  const lists = useLists();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  if (!lists.data) return <><h1>{title}</h1><LoadError error={lists.error} /></>;
  const state = lists.data;
  const active = (name: ListName) => state.active[name] ?? [];
  const inactive = (name: ListName) => state.inactive[name] ?? [];
  async function add(name: ListName) {
    const option = (drafts[name] ?? "").trim();
    if (!option) return;
    const same = (o: string) => o.toLowerCase() === option.toLowerCase();
    if (active(name).some(same)) { flash(`“${option}” is already in ${name}.`, "warn"); return; }
    if (same(NOT_SET)) { flash(NOT_SET_REFUSED, "warn"); return; }   // a reserved filter option
    setDrafts({ ...drafts, [name]: "" });
    // Adding a deactivated option brings it back
    await saveList(state, name, [...active(name), inactive(name).find(same) ?? option], inactive(name).filter((o) => !same(o)));
    flash(`Added “${option}” to ${name}.`);
  }
  async function deactivate(name: ListName, option: string) {
    await saveList(state, name, active(name).filter((o) => o !== option), [...inactive(name), option]);
    flash(`Deactivated “${option}” in ${name}. Work items that already use it keep it; it's no longer offered.`);
  }
  async function reactivate(name: ListName, option: string) {
    await saveList(state, name, [...active(name), option], inactive(name).filter((o) => o !== option));
    flash(`Reactivated “${option}” in ${name}.`);
  }
  return (
    <>
      <h1>{title}</h1>
      <div className="lists-grid">
        {(Object.keys(DEFAULT_LISTS) as ListName[]).map((name) => (
          <section key={name} className="card list-card">
            <h2 className="card-title">{name}<span className="badge usa-tag plain"><span className="sr-only">, </span>{active(name).length}<span className="sr-only"> active</span></span></h2>
            <FlipList className="chips" listKey={active(name).join("|")}>
              {active(name).map((o) => (
                <button key={o} data-flip={o} className="chip" title={`Deactivate ${o}`} aria-label={`Deactivate ${o}`} onClick={() => deactivate(name, o)}>
                  {o} <Icon name="close" size={14} />
                </button>
              ))}
            </FlipList>
            {inactive(name).length > 0 && (
              <details className="inactive-options">
                <summary className="caption">{inactive(name).length} deactivated</summary>
                <div className="chips">
                  {inactive(name).map((o) => (
                    <button key={o} className="chip off" title={`Reactivate ${o}`} onClick={() => reactivate(name, o)}>
                      {o} <Icon name="add" size={14} />
                    </button>
                  ))}
                </div>
              </details>
            )}
            <form className="add-option" onSubmit={(e) => { e.preventDefault(); add(name); }}>
              <input className="usa-input" type="text" placeholder="New option" maxLength={80} value={drafts[name] ?? ""}
                aria-label={`New option for ${name}`} onChange={(e) => setDrafts({ ...drafts, [name]: e.target.value })} />
              <button type="submit" className="btn usa-button usa-button--outline"><Icon name="add" /> Add Option</button>
            </form>
          </section>
        ))}
      </div>
    </>
  );
}

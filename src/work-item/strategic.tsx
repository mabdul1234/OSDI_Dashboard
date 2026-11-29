// Strategic Importance: the SFA ranking (one rank per SFA the work item is tagged to), OSDI's priority fields, and the
// HITS scorecard (nine criteria scored 1-5; the Strategic Score is their average).
import { useContext, useState } from "react";
import { Field, SCORE_CRITERIA, SCORE_DOMAINS, scoreField } from "../config";
import { Bubble, FormInputs, HideEmptyContext, Message, ScoreChip, SfaRankContext, ShowFields } from "../components";
import { Proposal, Value, asList, cleanValue, isPending, isProposer, scoreTone, sfaValue } from "../logic";
import { setSfaRank, useSfaRanks } from "../store";
import { Flash, errorText } from "../pages";
import { Expand } from "../motion";
import { SectionProps, SectionShell, cardEditable, sectionFields, useSectionEditor, workflowLink } from "./sections";

// --- Strategic importance: priorities and Dave's scorecard -------------------------

export function StrategicSection({ proposal, person, flash, canEdit: canEditAny, showEvaluation, workflowEdits, reveal }: SectionProps) {
  const canEdit = cardEditable(canEditAny, workflowEdits);
  const link = (f: Field) => workflowLink(f, canEditAny, reveal, workflowEdits);
  const all = sectionFields("Strategic Importance", proposal, showEvaluation, person).filter((f) => f.type !== "sfaRank");
  const plain = all.filter((f) => f.type !== "score");
  const ranked = showEvaluation && !isProposer(person) && sectionFields("Strategic Importance", proposal, showEvaluation, person)
    .some((f) => f.type === "sfaRank");
  const editor = useSectionEditor(proposal, all, canEdit, flash, person);
  const canScore = all.some((f) => f.type === "score" && canEdit(f));
  const working = editor.editing
    ? { ...proposal, ...Object.fromEntries(all.map((f) => [f.name, cleanValue(f, editor.values[f.name] ?? "")])) }
    : proposal;
  const showScorecard = all.some((f) => f.type === "score"); // internal: proposers don't see it
  const hideEmpty = useContext(HideEmptyContext);
  // The scorecard folds to its summary line (score + domain averages); it opens itself while the section is in Edit
  const [cardOpen, setCardOpen] = useState(false);
  const scorecardOpen = cardOpen || editor.editing;
  const domainAverage = (domain: string) => {
    const scores = SCORE_CRITERIA.filter((c) => c.domain === domain).map((c) => Number(working[scoreField(c.key)]) || 0).filter((n) => n > 0);
    return scores.length ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1) : "—";
  };
  if (!all.length) return null;
  const blank = (v: Value | undefined) => v === null || v === undefined || (typeof v === "string" && !v.trim()) || (Array.isArray(v) && !v.length);
  const nothing = !ranked && !showScorecard && !editor.editing && hideEmpty && plain.every((f) => blank(proposal[f.name]));
  return (
    <SectionShell title="Strategic Importance" editor={editor}>
      {nothing && <p className="caption">Nothing here yet.</p>}
      {ranked && <SfaRanking proposal={proposal} person={person} flash={flash} />}
      {editor.editing
        ? <FormInputs fields={plain.filter(canEdit)} values={editor.values} setValues={editor.setValues} canEdit={canEdit} />
        : <ShowFields fields={plain} record={proposal} action={link} />}
      {showScorecard && <>
      <h3 className="sub-head">HITS Scorecard</h3>
      <div className="score-summary">
        <ScoreChip proposal={working} long />
        {SCORE_DOMAINS.map((d) => (
          <span key={d.name} className="domain-average">
            {d.name.replace(/^[A-Z] - /, "")} <b className="tnum">{domainAverage(d.name)}</b>
          </span>
        ))}
        {!editor.editing && (
          <button type="button" className="link-button score-toggle" aria-expanded={scorecardOpen} aria-controls="scorecard"
            onClick={() => setCardOpen(!cardOpen)}>
            {scorecardOpen ? "Hide Scorecard" : `Show Scorecard (${SCORE_CRITERIA.length} criteria)`}
          </button>
        )}
      </div>
      <Expand open={scorecardOpen}>
      <div id="scorecard">
      <p className="caption score-legend">
        <span className="legend-inline"><i style={{ background: scoreTone(4).solid }} />4 and up</span>
        <span className="legend-inline"><i style={{ background: scoreTone(3).solid }} />3 to 4</span>
        <span className="legend-inline"><i style={{ background: scoreTone(1).solid }} />under 3</span>
      </p>
      {SCORE_DOMAINS.map((domain) => (
        <div key={domain.name} className="score-domain">
          <div className="domain-head"><b>{domain.name}</b> <span className="caption">{domain.question}</span></div>
          {SCORE_CRITERIA.filter((c) => c.domain === domain.name).map((c) => {
            const name = scoreField(c.key);
            const raw = editor.editing ? editor.values[name] : proposal[name];
            const n = Number(raw) || 0;
            return (
              <div key={c.key} className="criterion">
                <div className="criterion-name"><b>{c.key}</b> {c.name}<div className="caption">{c.question}</div></div>
                <div className="criterion-score">
                  {editor.editing && canScore ? (
                    <div className="score-buttons" role="radiogroup" aria-label={`${c.key} ${c.name}`}>
                      {[1, 2, 3, 4, 5].map((v) => (
                        <button key={v} type="button" role="radio" aria-checked={n === v} className={n === v ? "on" : ""}
                          onClick={() => editor.setValues({ ...editor.values, [name]: n === v ? "" : String(v) })}>{v}</button>
                      ))}
                    </div>
                  ) : (
                    <div className="score-dots" aria-label={n ? `${n} of 5` : "Not scored"}>
                      {[1, 2, 3, 4, 5].map((v) => <i key={v} className={v <= n ? "on" : ""} style={v <= n ? { background: scoreTone(n).solid } : undefined} />)}
                      <b>{n || "—"}</b>
                    </div>
                  )}
                  <div className="anchor">{n ? c.anchors[5 - n] : "Not scored yet"}</div>
                </div>
              </div>
            );
          })}
        </div>
      ))}
      </div>
      </Expand>
      </>}
    </SectionShell>
  );
}

// --- SFA Priority: each SFA's ranking ---------------------------------------------------

/** "Ranked #2 of 15 in HITS", one line per SFA the proposal is tagged to, with Set rank / Remove for whoever ranks
 * that SFA (its manager, or the core team). A rank that's taken moves the others down: it asks first. */
function SfaRanking({ proposal: p, person, flash }: { proposal: Proposal; person: string; flash: Flash }) {
  const sfas = asList(p.SFA);
  if (!sfas.length || isPending(p)) return null;
  return (
    <div className="rank-panel" data-field="SFA Priority">
      <div className="f-label">SFA Priority</div>
      {sfas.map((sfa) => <RankRow key={sfa} proposal={p} sfa={sfa} person={person} flash={flash} />)}
    </div>
  );
}

function RankRow({ proposal: p, sfa, person, flash }: { proposal: Proposal; sfa: string; person: string; flash: Flash }) {
  const { canEditSfa } = useContext(SfaRankContext);
  const active = p.Status === "Active";
  const info = useSfaRanks(sfa, active);
  const rank = sfaValue(p["SFA Priority"], sfa);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const others = (info.data?.ranked ?? []).filter((r) => r.id !== p.ID);
  const max = others.length + 1;
  const editable = active && canEditSfa(sfa);
  /** Which way a change moves the others ("down" when it takes a place, "up" when it gives one back) */
  const direction = (target: number | null) => (target !== null && (rank === null || target < rank) ? "down" : "up");
  /** A change that moves others applies at once, with Undo in its note: Undo sets this proposal's old rank again
   * through the same database function, which moves every other proposal back to where it was. */
  async function apply(target: number | null) {
    setBusy(true);
    const was = rank;
    try {
      const moved = await setSfaRank(p, sfa, target, person);   // one atomic move in the database
      const what = target === null ? `Taken out of the ${sfa} ranking` : `Ranked #${target} in ${sfa}`;
      const others = moved ? `; ${moved} other${moved === 1 ? "" : "s"} moved ${direction(target)}` : "";
      flash(`${what}${others}.`, "ok", moved ? {
        undo: () => {
          setSfaRank(p, sfa, was, person)
            .then(() => flash(`Undone: ${was === null ? `not ranked in ${sfa}` : `#${was} in ${sfa}`} again, and the others are back where they were.`))
            .catch((e) => flash(`Couldn't undo the ranking: ${errorText(e)}`, "error"));
        },
      } : undefined);
      setValue(""); setError(null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  function ask(target: number | null) {
    if (target !== null && (!Number.isInteger(target) || target < 1 || target > max)) {
      setError(`Pick a rank from 1 to ${max} in ${sfa}.`);
      return;
    }
    apply(target);
  }
  const of = info.data ? ` of ${info.data.active}` : "";
  return (
    <div className="rank-row" data-sfa={sfa}>
      <div className="rank-text">
        <Bubble field="SFA" value={sfa} />
        {rank !== null ? <b>Ranked #{rank}{of} in {sfa}</b> : <span>Not ranked in {sfa}{info.data ? ` (${info.data.ranked.length}${of} ranked)` : ""}</span>}
      </div>
      {editable && (
        <form className="rank-edit" onSubmit={(e) => { e.preventDefault(); ask(Number(value)); }}>
          <label className="sr-only" htmlFor={`rank-${sfa}`}>New rank in {sfa}</label>
          <input className="usa-input" id={`rank-${sfa}`} type="number" min={1} max={max} step={1} inputMode="numeric" placeholder={`1–${max}`}
            value={value} onChange={(e) => setValue(e.target.value)} aria-label={`Rank in ${sfa}`} />
          <button type="submit" className="btn-tertiary usa-button usa-button--unstyled" disabled={busy || !value}>Set Rank</button>
          {rank !== null && <button type="button" className="btn-tertiary usa-button usa-button--unstyled" disabled={busy} onClick={() => ask(null)}>Remove Rank</button>}
        </form>
      )}
      {error && <Message kind="error">{error}</Message>}
    </div>
  );
}

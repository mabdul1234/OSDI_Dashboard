// Core Team actions shown near the top of a work item: the intake review (accept into SFAs, or deny), Reopen a
// finished item, and Return to Intake for archived work.
import { useRef, useState } from "react";
import { SFAS } from "../config";
import { Icon, InlineConfirm, Message, Pills } from "../components";
import { Proposal, closedHome } from "../logic";
import { decideIntake, reopenProposal, returnToIntake } from "../store";

// --- The core team's intake decision ------------------------------------------------

export function IntakeReview({ proposal, person, flash, onDone }: {
  proposal: Proposal; person: string; flash: (m: string) => void; onDone: () => void;
}) {
  const suggested = String(proposal["Suggested SFA"] ?? "");
  const [sfas, setSfas] = useState<string[]>(SFAS.includes(suggested) ? [suggested] : []);
  const [notes, setNotes] = useState("");
  const [declineAs, setDeclineAs] = useState<"Rejected" | "Future Potential">("Rejected");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);   // denying asks first (it can't be undone with one press)
  const denyRef = useRef<HTMLButtonElement>(null);
  function askDeny() {
    if (!reason.trim()) { setError("Please give an Archive Reason (it's shown with the work item)."); return; }
    setError(null);
    setConfirming(true);
  }
  async function decide(accept: boolean) {
    setBusy(true);
    try {
      await decideIntake(proposal, person, accept ? { accept, sfas, notes } : { accept, status: declineAs, reason, notes });
      flash(accept
        ? `Accepted “${proposal.Title}” and delegated it to ${sfas.join(" and ")}. It's now on the Dashboard and in the Work Tracker.`
        : `Denied “${proposal.Title}” as ${declineAs}. It's in ${closedHome(declineAs)}.`);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }
  return (
    <section className="card intake-review">
      <div className="section-head"><h2><Icon name="inbox" /> Intake Review</h2></div>
      <p className="caption">Suggested SFA: <b>{suggested || "none"}</b></p>
      <div className="intake-columns">
        <div>
          <h3 className="decide-head">Accept</h3>
          <div className="input-label">Delegate to SFA(s) *</div>
          <Pills field="SFA" options={SFAS} picked={sfas} onChange={setSfas} />
          <label className="input-box intake-note">
            <span className="input-label">Intake Notes</span>
            <textarea className="usa-textarea" rows={2} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
          <button className="btn primary usa-button" disabled={busy || !sfas.length} onClick={() => decide(true)}>
            <Icon name="check" /> Accept &amp; Delegate to {sfas.length ? sfas.join(" + ") : "SFA"}
          </button>
        </div>
        <div className="decline">
          <h3 className="decide-head">Or Deny</h3>
          <div className="grid2">
            <label className="input-box">
              <span className="input-label">Deny As</span>
              <select className="usa-select" value={declineAs} onChange={(e) => { setDeclineAs(e.target.value as typeof declineAs); setConfirming(false); }}>
                <option value="Rejected">Rejected</option>
                <option value="Future Potential">Future Potential (Idea Bank)</option>
              </select>
            </label>
            <label className="input-box">
              <span className="input-label">Archive Reason *</span>
              <input className="usa-input" type="text" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
          </div>
          <button ref={denyRef} className="btn danger usa-button usa-button--outline" disabled={busy} onClick={askDeny}>Deny</button>
          {confirming && (
            <InlineConfirm danger busy={busy} returnTo={denyRef} confirmLabel={`Deny as ${declineAs}`}
              title={<>Deny “{String(proposal.Title)}” as {declineAs}? It goes to {closedHome(declineAs)}.</>}
              onCancel={() => setConfirming(false)} onConfirm={() => decide(false)}>
              It won't reach the Dashboard, the Work Tracker or the SFAs. The Core Team can bring it back later with Return to Intake.
            </InlineConfirm>
          )}
        </div>
      </div>
      {error && <Message kind="error">{error}</Message>}
    </section>
  );
}

// --- Reopening a finished proposal (core team) -------------------------------------------

export function Reopen({ proposal, person, flash }: { proposal: Proposal; person: string; flash: (m: string) => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try {
      await reopenProposal(proposal, person, reason);
      flash(`Reopened “${proposal.Title}”: it's Active at its last stage again, waiting for a new Outcome.`);
      setReason("");
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card return-intake">
      <div><b>Finished: {String(proposal.Outcome)}</b> <span className="caption">· {String(proposal.Status)}</span></div>
      <div className="return-row">
        <input className="usa-input" type="text" maxLength={500} placeholder="Why it's being reopened *" value={reason}
          aria-label="Reason for reopening" onChange={(e) => setReason(e.target.value)} />
        <button className="btn primary usa-button" disabled={busy || !reason.trim()} onClick={go}><Icon name="restart" /> Reopen</button>
      </div>
      {error && <Message kind="error">{error}</Message>}
    </section>
  );
}

// --- Bringing an archived proposal back (core team) -------------------------------------

export function ReturnToIntake({ proposal, person, flash }: { proposal: Proposal; person: string; flash: (m: string) => void }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try {
      await returnToIntake(proposal, person, note);
      flash(`Returned “${proposal.Title}” to Intake for another review.`);
      setNote("");
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card return-intake">
      <div>
        <b>{proposal.Status === "Future Potential" ? "In the Idea Bank as Future Potential" : `Closed as ${String(proposal.Status)}`}</b>
        {proposal["Archive Reason"] && <span className="caption"> · {String(proposal["Archive Reason"])}</span>}
      </div>
      <div className="return-row">
        <input className="usa-input" type="text" maxLength={500} placeholder="Why it's coming back (optional)" value={note}
          aria-label="Note for returning to Intake" onChange={(e) => setNote(e.target.value)} />
        <button className="btn primary usa-button" disabled={busy} onClick={go}><Icon name="inbox" /> Return to Intake</button>
      </div>
      {error && <Message kind="error">{error}</Message>}
    </section>
  );
}

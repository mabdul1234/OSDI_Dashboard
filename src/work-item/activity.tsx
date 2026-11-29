// The Activity Log: every submission, edit, decision and stage move, newest first, with each field's old and new value.
import { useState } from "react";
import { Value, showValue, statusLabel } from "../logic";
import { Activity, useActivity } from "../store";
import { LoadError } from "../pages";

// --- Activity Log ---------------------------------------------------------------------

/** A note as people read it. Old ranking notes were written "(2 other proposals moved)"; they read in today's words.
 * The stored row is never rewritten, and notes people typed are shown as written. */
const noteText = (a: Activity) => a.action === "ranked"
  ? (a.note ?? "").replace(/(\d+) other proposal(s?) moved/, (_m, n: string, s: string) => `${n} other work item${s} moved`) : a.note;

const ACTION_LABELS: Record<Activity["action"], string> = {
  submitted: "Submitted", edited: "Edited", intake_accepted: "Accepted at intake", intake_denied: "Denied at intake",
  returned_to_intake: "Returned to Intake", stage_advanced: "Advanced to the next stage", gate_deferred: "Gate deferred",
  gate_rejected: "Rejected at the gate", sent_back: "Sent back to an earlier stage", completed: "Finished",
  reopened: "Reopened", ranked: "SFA ranking changed", rank_shifted: "Moved in the SFA ranking",
  rank_released: "SFA ranking places released", stage_renamed: "Stage renamed in workflow update", file_added: "File or link added",
  file_removed: "File or link removed", gate_archived: "Closed at a decision",
};

function shortValue(field: string, value: Value): string {
  const text = field === "Status" ? statusLabel(value) || "—" : showValue(field, value);
  return text.length > 120 ? text.slice(0, 117) + "…" : text;
}

const ACTIVITY_SHOWN = 10;   // the newest ten; "Show all (n)" for the rest

/** `onlyBy`: show just this person's own entries (proposers don't see OSDI's internal activity). */
export function ActivityLog({ id, onlyBy }: { id: number; onlyBy?: string }) {
  const activity = useActivity(id);
  const entries = activity.data?.filter((a) => !onlyBy || a.actor === onlyBy);
  const [all, setAll] = useState(false);
  const shown = entries && !all ? entries.slice(0, ACTIVITY_SHOWN) : entries;
  return (
    <section className="card detail-section" id="activity-log" data-nav="Activity Log">
      <div className="section-head"><h2>Activity Log</h2>{onlyBy && <span className="caption">your own activity</span>}</div>
      {activity.error ? <LoadError error={activity.error} />
        : !entries ? <p className="caption">Loading…</p>
          : !entries.length ? <p className="caption">No activity recorded yet.</p> : (
            <ol className="activity">
              {shown!.map((a) => (
                <li key={a.id}>
                  <div className="activity-head">
                    <b>{ACTION_LABELS[a.action] ?? a.action}</b>
                    <span className="caption">
                      {a.actor ?? "Someone"} · {new Date(a.at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}
                    </span>
                  </div>
                  {a.changes && Object.keys(a.changes).length > 0 && (
                    <ul className="activity-changes">
                      {Object.entries(a.changes).map(([field, c]) => (
                        <li key={field} title={`${field}: ${shortValue(field, c.from)} → ${shortValue(field, c.to)}`}>
                          <span className="f-label">{field}</span> {shortValue(field, c.from)} <span aria-label="changed to">→</span> <b>{shortValue(field, c.to)}</b>
                        </li>
                      ))}
                    </ul>
                  )}
                  {a.note && <div className="activity-note">“{noteText(a)}”</div>}
                </li>
              ))}
            </ol>
          )}
      {entries && entries.length > ACTIVITY_SHOWN && (
        <button type="button" className="link-button activity-more" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? `Show the ${ACTIVITY_SHOWN} newest` : `Show all (${entries.length})`}
        </button>
      )}
    </section>
  );
}

// DASHBOARD: status summary (donut + tiles), status of work per SFA, active work by stage, and the intake alert.
import { STATUSES, STATUS_TONES, TONES } from "../config";
import { Message } from "../components";
import { SfaStatusChart, StageChart, StatusDonut } from "../charts";
import { isCoreTeam, visibilityFor } from "../logic";
import { useAccess, useIntakeCount, useStats } from "../store";
import { LoadError, PageProps } from "./shared";

// --- Dashboard ----------------------------------------------------------------

export function Dashboard({ person, title = "Dashboard Overview" }: PageProps & { title?: string }) {
  const access = useAccess();
  const stats = useStats(visibilityFor(person, access.data));
  const intake = useIntakeCount(isCoreTeam(person));
  if (!stats.data) return <><h1>{title}</h1><LoadError error={stats.error ?? access.error} />{!stats.error && <p className="caption">Loading…</p>}</>;
  const { byStatus, bySfaStatus, activeByStage, activeBudget } = stats.data;
  const counts = Object.fromEntries(STATUSES.map((s) => [s, byStatus[s] ?? 0]));
  const total = STATUSES.reduce((t, s) => t + counts[s], 0);
  return (
    <>
      <h1>{title}</h1>
      <LoadError error={stats.error} />
      {/* Only the core team can open Intake, so only they get the banner (the count may be cached from another role) */}
      {isCoreTeam(person) && !!intake.data && (
        <Message kind="warn" className="intake-alert">
          <span className="intake-alert-row">
            <b>{intake.data} {intake.data === 1 ? "item" : "items"} to be reviewed</b>
            <a className="btn usa-button usa-button--outline review-btn" href="#/tasks">Review Them</a>
          </span>
        </Message>
      )}
      <section className="card">
        <h2 className="card-title">Status Summary</h2>
        <div className="status-summary">
          <div className="donut-cell">{total > 0 && <StatusDonut counts={counts} total={total} />}</div>
          <div className="status-tiles">
            {STATUSES.map((s) => (
              <div key={s} className="status-tile">
                <div className="t"><i style={{ background: TONES[STATUS_TONES[s]].solid }} aria-hidden="true" />{s}</div>
                <div className="n">{counts[s].toLocaleString()}</div>
              </div>
            ))}
            <div className="status-tile budget">
              <div className="t"><i className="budget-dot" aria-hidden="true" />Active Working Budget</div>
              <div className="n">${(activeBudget / 1e6).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}M</div>
            </div>
          </div>
        </div>
      </section>
      <div className="two-col">
        <section className="card">
          <h2 className="card-title">Status of Work per SFA</h2>
          <SfaStatusChart cells={bySfaStatus} />
        </section>
        <section className="card">
          <h2 className="card-title">Active Work by Stage</h2>
          <StageChart byStage={activeByStage} />
        </section>
      </div>
    </>
  );
}

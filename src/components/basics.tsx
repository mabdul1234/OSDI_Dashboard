// Small shared pieces: icons, the logo, save-button labels, colored bubbles and score chips, alerts (Message), the
// in-page confirm, and the React contexts the pages share (dropdown lists, SFA ranking, form errors, help, empty fields).
import { ReactNode, createContext, useContext, useEffect, useId, useRef, useState } from "react";
import { LOGO_ALT, LOGO_FILE } from "../config";
import {
  Lists, Proposal, Value, defaultLists, scoreLabel, scoreTone, statusLabel, strategicScore, toneOf,
} from "../logic";

const ICON_PATHS: Record<string, string> = {
  dashboard: "M520-600v-240h320v240H520ZM120-440v-400h320v400H120Zm400 320v-400h320v400H520Zm-400 0v-240h320v240H120Zm80-400h160v-240H200v240Zm400 320h160v-240H600v240Zm0-480h160v-80H600v80ZM200-200h160v-80H200v80Zm160-320Zm240-160Zm0 240ZM360-280Z",
  list: "M280-600v-80h560v80H280Zm0 160v-80h560v80H280Zm0 160v-80h560v80H280ZM160-600q-17 0-28.5-11.5T120-640q0-17 11.5-28.5T160-680q17 0 28.5 11.5T200-640q0 17-11.5 28.5T160-600Zm0 160q-17 0-28.5-11.5T120-480q0-17 11.5-28.5T160-520q17 0 28.5 11.5T200-480q0 17-11.5 28.5T160-440Zm0 160q-17 0-28.5-11.5T120-320q0-17 11.5-28.5T160-360q17 0 28.5 11.5T200-320q0 17-11.5 28.5T160-280Z",
  archive: "M200-80q-33 0-56.5-23.5T120-160v-451q-18-11-29-28.5T80-680v-120q0-33 23.5-56.5T160-880h640q33 0 56.5 23.5T880-800v120q0 23-11 40.5T840-611v451q0 33-23.5 56.5T760-80H200Zm0-520v440h560v-440H200Zm-40-80h640v-120H160v120Zm200 280h240v-80H360v80Zm120 20Z",
  lightbulb: "M480-80q-33 0-56.5-23.5T400-160h160q0 33-23.5 56.5T480-80ZM320-200v-80h320v80H320Zm10-120q-69-41-109.5-110T180-580q0-125 87.5-212.5T480-880q125 0 212.5 87.5T780-580q0 81-40.5 150T630-320H330Zm24-80h252q45-32 69.5-79T700-580q0-92-64-156t-156-64q-92 0-156 64t-64 156q0 54 24.5 101t69.5 79Zm126 0Z",
  lock: "M240-80q-33 0-56.5-23.5T160-160v-400q0-33 23.5-56.5T240-640h40v-80q0-83 58.5-141.5T480-920q83 0 141.5 58.5T680-720v80h40q33 0 56.5 23.5T800-560v400q0 33-23.5 56.5T720-80H240Zm0-80h480v-400H240v400Zm240-120q33 0 56.5-23.5T560-360q0-33-23.5-56.5T480-440q-33 0-56.5 23.5T400-360q0 33 23.5 56.5T480-280ZM360-640h240v-80q0-50-35-85t-85-35q-50 0-85 35t-35 85v80Z",
  description: "M320-240h320v-80H320v80Zm0-160h320v-80H320v80ZM240-80q-33 0-56.5-23.5T160-160v-640q0-33 23.5-56.5T240-880h320l240 240v480q0 33-23.5 56.5T720-80H240Zm280-520v-200H240v640h480v-440H520ZM240-800v200-200 640-640Z",
  filter: "M400-240v-80h160v80H400ZM240-440v-80h480v80H240ZM120-640v-80h720v80H120Z",
  close: "m256-200-56-56 224-224-224-224 56-56 224 224 224-224 56 56-224 224 224 224-56 56-224-224-224 224Z",
  restart: "M440-122q-121-15-200.5-105.5T160-440q0-66 26-126.5T260-672l57 57q-38 34-57.5 79T240-440q0 88 56 155.5T440-202v80Zm80 0v-80q87-16 143.5-83T720-440q0-100-70-170t-170-70h-3l44 44-56 56-140-140 140-140 56 56-44 44h3q134 0 227 93t93 227q0 121-79.5 211.5T520-122Z",
  add: "M440-440H200v-80h240v-240h80v240h240v80H520v240h-80v-240Z",
  chevron: "M480-345 240-585l56-56 184 184 184-184 56 56-240 240Z",
  settings: "m370-80-16-128q-13-5-24.5-12T307-235l-119 50L78-375l103-78q-1-7-1-13.5v-27q0-6.5 1-13.5L78-585l110-190 119 50q11-8 23-15t24-12l16-128h220l16 128q13 5 24.5 12t22.5 15l119-50 110 190-103 78q1 7 1 13.5v27q0 6.5-2 13.5l103 78-110 190-118-50q-11 8-23 15t-24 12L590-80H370Zm70-80h79l14-106q31-8 57.5-23.5T639-327l99 41 39-68-86-65q5-14 7-29.5t2-31.5q0-16-2-31.5t-7-29.5l86-65-39-68-99 42q-22-23-48.5-38.5T533-694l-13-106h-79l-14 106q-31 8-57.5 23.5T321-633l-99-41-39 68 86 64q-5 15-7 30t-2 32q0 16 2 31t7 30l-86 65 39 68 99-42q22 23 48.5 38.5T427-266l13 106Zm42-180q58 0 99-41t41-99q0-58-41-99t-99-41q-59 0-99.5 41T342-480q0 58 40.5 99t99.5 41Zm-2-140Z",
  warning: "m40-120 440-760 440 760H40Zm138-80h604L480-720 178-200Zm302-40q17 0 28.5-11.5T520-280q0-17-11.5-28.5T480-320q-17 0-28.5 11.5T440-280q0 17 11.5 28.5T480-240Zm-40-120h80v-200h-80v200Zm40-100Z",
  error: "M480-280q17 0 28.5-11.5T520-320q0-17-11.5-28.5T480-360q-17 0-28.5 11.5T440-320q0 17 11.5 28.5T480-280Zm-40-160h80v-240h-80v240Zm40 360q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm0-320Z",
  qr: "M120-520v-320h320v320H120Zm80-80h160v-160H200v160Zm-80 480v-320h320v320H120Zm80-80h160v-160H200v160Zm320-320v-320h320v320H520Zm80-80h160v-160H600v160Zm160 480v-80h80v80h-80ZM520-360v-80h80v80h-80Zm80 80v-80h80v80h-80Zm-80 80v-80h80v80h-80Zm80 80v-80h80v80h-80Zm80-80v-80h80v80h-80Zm0-160v-80h80v80h-80Zm80 80v-80h80v80h-80Z",
  check: "M382-240 154-468l57-57 171 171 367-367 57 57-424 424Z",
  inbox: "M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h560q33 0 56.5 23.5T840-760v560q0 33-23.5 56.5T760-120H200Zm0-80h560v-120H640q-30 38-71.5 59T480-240q-47 0-88.5-21T320-320H200v120Zm280-120q38 0 69-22t43-58h168v-360H200v360h168q12 36 43 58t69 22ZM200-200h560-560Z",
  flow: "M600-120v-120H440v-400h-80v120H80v-320h280v120h240v-120h280v320H600v-120h-80v320h80v-120h280v320H600ZM160-600h120v-160H160v160Zm520 400h120v-160H680v160Zm0-400h120v-160H680v160Z",
  tune: "M440-120v-240h80v80h320v80H520v80h-80Zm-320-80v-80h240v80H120Zm160-160v-80H120v-80h160v-80h80v240h-80Zm160-80v-80h400v80H440Zm160-160v-240h80v80h160v80H680v80h-80Zm-480-80v-80h400v80H120Z",
  up: "M440-160v-487L216-423l-56-57 320-320 320 320-56 57-224-224v487h-80Z",
  down: "M440-800v487L216-537l-56 57 320 320 320-320-56-57-224 224v-487h-80Z",
  back: "m313-440 224 224-57 56-320-320 320-320 57 56-224 224h487v80H313Z",
  open: "M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h280v80H200v560h560v-280h80v280q0 33-23.5 56.5T760-120H200Zm188-212-56-56 372-372H560v-80h280v280h-80v-144L388-332Z",
  science: "M200-120q-51 0-72.5-45.5T138-250l222-270v-240h-40q-17 0-28.5-11.5T280-800q0-17 11.5-28.5T320-840h320q17 0 28.5 11.5T680-800q0 17-11.5 28.5T640-760h-40v240l222 270q32 39 10.5 84.5T760-120H200Zm0-80h560L520-492v-268h-80v268L200-200Zm280-280Z",
  edit: "M200-200h57l391-391-57-57-391 391v57Zm-80 80v-170l528-527q12-11 26.5-17t30.5-6q16 0 31 6t26 18l55 56q12 11 17.5 26t5.5 30q0 16-5.5 30.5T817-647L290-120H120Zm640-584-56-56 56 56Zm-141 85-28-29 57 57-29-28Z",
};

export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 -960 960 960" aria-hidden="true">
      <path d={ICON_PATHS[name]} fill="currentColor" />
    </svg>
  );
}

/** A save button's label with its feedback: at rest the label itself (unchanged), "Saving…" while the request runs,
 * then a check and "Saved" for a moment. The resting label still sets the width, so the button never jumps. */
export function SaveLabel({ phase, children }: { phase: "idle" | "saving" | "saved"; children: ReactNode }) {
  return (
    <span className="save-label" data-phase={phase}>
      <span className="save-rest">{children}</span>
      {phase !== "idle" && (
        <span className="save-state">{phase === "saving" ? "Saving…" : <><Icon name="check" size={16} /> Saved</>}</span>
      )}
    </span>
  );
}

/** The editable dropdown lists, shared with every form (the app loads them once). */
export const ListsContext = createContext<Lists>(defaultLists());
export const useListOptions = () => useContext(ListsContext);

/** For per-SFA fields (SFA Priority): which SFAs the proposal has, and which of them this person may set. */
export const SfaRankContext = createContext<{ sfas: string[]; canEditSfa: (sfa: string) => boolean }>({
  sfas: [], canEditSfa: () => false,
});

/** Fields a form's last error is about (it names them), and that error's id: their inputs get aria-invalid and
 * aria-describedby pointing at it. */
export const InvalidContext = createContext<{ names: string[]; describedBy?: string }>({ names: [] });
/** Field help (the small text under an input) shows only on the submission forms; the work item page leaves it out */
export const HelpContext = createContext(false);

/** Read-only fields with no value are left out (the Workflow still has them all). */
export const HideEmptyContext = createContext(false);

/** Where a proposal's own page lives. */
export const proposalHref = (id: number) => `#/p/${id}`;

/** The logo before the app's title (LOGO_FILE in config.ts). It hides itself while the file isn't there. */
export function Logo() {
  const [missing, setMissing] = useState(!LOGO_FILE);
  if (missing) return null;
  return <img src={LOGO_FILE} alt={LOGO_ALT} className="top-logo" onError={() => setMissing(true)} />;
}

// --- Bubbles ------------------------------------------------------------------

/** One rounded, colored bubble (SFA, Status, Work Type). */
export function Bubble({ field, value }: { field: string; value: Value | undefined }) {
  const tone = toneOf(field, value);
  return (
    <span className="bubble usa-tag" style={{ background: tone.tint, color: tone.ink, borderColor: tone.solid }}>
      {field === "Status" ? statusLabel(value) : String(value)}
    </span>
  );
}

/** The strategic score as a colored chip: green (4-5), yellow (3-4), red (under 3), grey (not scored). */
export function ScoreChip({ proposal, long = false }: { proposal: Proposal; long?: boolean }) {
  const { score, scored } = strategicScore(proposal);
  const tone = scoreTone(score);
  return (
    <span className="score-chip usa-tag" style={{ background: tone.tint, color: tone.ink, borderColor: tone.solid }}>
      <i style={{ background: tone.solid }} />
      {score === null ? (long ? "Not scored yet" : "—") : score.toFixed(1)}
      {long && score !== null && <> · {scoreLabel(score)}{scored < 9 && ` (${scored}/9 scored)`}</>}
    </span>
  );
}


/** The in-page confirm for the three things that can't be undone with one press (rejecting at a decision, denying at
 * intake, recording an Outcome). It opens under the button that asked, styled as a popover, with focus on Cancel;
 * Escape or Cancel closes it and puts focus back on that button. */
export function InlineConfirm({ title, children, confirmLabel, danger = false, busy = false, onConfirm, onCancel, returnTo }: {
  title: ReactNode; children?: ReactNode; confirmLabel: ReactNode; danger?: boolean; busy?: boolean;
  onConfirm: () => void; onCancel: () => void; returnTo?: React.RefObject<HTMLElement>;
}) {
  const id = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const cancelButton = cancelRef.current;
    if (!cancelButton) return;
    cancelButton.focus({ preventScroll: true });
    // it opens under the button that asked, which may be near the bottom of the window: bring the whole panel into view
    cancelButton.closest(".inline-confirm")?.scrollIntoView({ block: "nearest" });
  }, []);
  const cancel = () => {
    onCancel();
    const back = returnTo?.current;
    if (back) requestAnimationFrame(() => back.focus());
  };
  return (
    <div className="inline-confirm" role="alertdialog" aria-labelledby={`${id}-t`} aria-describedby={children ? `${id}-d` : undefined}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); cancel(); } }}>
      <p className="confirm-title" id={`${id}-t`}>{title}</p>
      {children && <p className="confirm-text" id={`${id}-d`}>{children}</p>}
      <div className="confirm-actions">
        <button type="button" className={danger ? "btn danger usa-button usa-button--outline" : "btn primary usa-button"} disabled={busy} onClick={onConfirm}>
          <SaveLabel phase={busy ? "saving" : "idle"}>{confirmLabel}</SaveLabel>
        </button>
        <button type="button" ref={cancelRef} className="btn usa-button usa-button--outline" onClick={cancel}>Cancel</button>
      </div>
    </div>
  );
}
const ALERT_TYPES = { ok: "success", error: "error", info: "info", warn: "warning" } as const;

/** A USWDS alert (slim). The icon and the tinted box carry the type; the words carry the message. */
export function Message({ kind, children, className = "" }: {
  kind: "ok" | "error" | "info" | "warn"; children: ReactNode; className?: string;
}) {
  return (
    <div className={`msg msg-${kind} usa-alert usa-alert--${ALERT_TYPES[kind]} usa-alert--slim ${className}`.trim()}
      role={kind === "error" ? "alert" : undefined}>
      <div className="usa-alert__body"><div className="usa-alert__text">{children}</div></div>
    </div>
  );
}

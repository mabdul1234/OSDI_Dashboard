// MY WORK (proposers) and the submission form used by My Work and by New Item on the Work Tracker.
import { useId, useRef, useState } from "react";
import { NOT_SURE, SFAS } from "../config";
import { proposalHref, Icon, IntakeFields, Message, InvalidContext, initialValues } from "../components";
import { Attachment, AttachmentsStep, uploadAttachments } from "../files";
import { Expand } from "../motion";
import { fieldsIn, visibilityFor } from "../logic";
import { submitProposal, useAccess } from "../store";
import { LoadError, PageProps, SUBMITTED_MESSAGE, cleanedProposal, errorText } from "./shared";
import { TABLES, TableBlock, TableColumns, useTable } from "./table";

// --- My Proposals -------------------------------------------------------------

/** My proposals: a proposer's own list, with "Submit a proposal" as the page's primary button. The form's open state is
 * the address (#/mine/new), so the header's "Submit a proposal" opens it from anywhere. */
export function MyProposals({ person, flash, title = "My Work", formOpen, setFormOpen }: PageProps & {
  title?: string; formOpen?: boolean; setFormOpen?: (open: boolean) => void;
}) {
  const access = useAccess();
  const table = useTable(person, TABLES.mine, visibilityFor(person, access.data), null);
  const [ownOpen, setOwnOpen] = useState(false);
  const open = formOpen ?? ownOpen;
  const setOpen = setFormOpen ?? setOwnOpen;
  return (
    <>
      <div className="page-head">
        <h1>{title}</h1>
        <div className="toolbar-end">
          {table.total > 0 && <TableColumns table={table} />}
          {!open && <button type="button" className="btn primary usa-button" onClick={() => setOpen(true)}><Icon name="add" /> Submit Work</button>}
        </div>
      </div>
      <Expand open={open}>
        <NewProposalForm person={person} flash={flash} onClose={() => setOpen(false)} />
      </Expand>
      <LoadError error={table.error} />
      <TableBlock table={table} empty="You haven't submitted any work yet." />
    </>
  );
}

/** The intake form. `staff`: the Core Team or an SFA manager submitting from Portfolio, with the Principal Investigator
 * first (their own name to start). Submitted By is always the person submitting: they may edit it while it's Pending,
 * whoever the PI is. */
export function NewProposalForm({ person, flash, onClose, staff = false }: PageProps & { onClose: () => void; staff?: boolean }) {
  const [sfa, setSfa] = useState("");
  const [pi, setPi] = useState(person);
  const [values, setValues] = useState(() => initialValues(fieldsIn("proposal")));
  const [error, setError] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const piHelp = useId();
  const errorId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  // The fields the error names: their inputs are marked invalid and point at the error; focus goes to the first
  const invalid = error ? [...(staff && !pi.trim() ? ["Principal Investigator"] : []),
    ...fieldsIn("proposal").map((f) => f.name).filter((n) => error.includes(n))] : [];
  const fail = (message: string) => {
    setError(message);
    requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
  };
  async function submit() {
    if (staff && !pi.trim()) { fail("Enter the Principal Investigator."); return; }
    try {
      const created = await submitProposal(person, cleanedProposal(values), sfa || NOT_SURE, {}, staff ? pi.trim() : person);
      const problems = await uploadAttachments(created.ID, person, attachments);
      const files = (attachments.length ? ` ${attachments.length - problems.length} of ${attachments.length} attachments added.` : "")
        + (problems.length ? " " + problems.join(" ") : "");
      if (staff) {
        flash(`Submitted. Work ${created.ID} is waiting for intake review.${files}`, problems.length ? "warn" : "ok",
          { undo: () => { location.hash = proposalHref(created.ID); }, label: "Open it" });
      } else {
        flash(`${SUBMITTED_MESSAGE} (“${created.Title}” is Work ${created.ID}.)${files}`, problems.length ? "warn" : "ok");
      }
      setAttachments([]);
      setValues(initialValues(fieldsIn("proposal")));
      setSfa("");
      setError(null);
      onClose();
    } catch (e) {
      fail(errorText(e));
    }
  }
  const piBad = invalid.includes("Principal Investigator");
  return (
    // On New proposal the page's h1 names the form; under My proposals the card has its own heading
    <section className="card new-proposal" aria-labelledby={staff ? undefined : "new-proposal-title"} aria-label={staff ? "Work item form" : undefined}>
      {!staff && <h2 className="card-title" id="new-proposal-title">Submit Work</h2>}
      <p className="caption required-note"><span aria-hidden="true">*</span> required</p>
      <form className="form" noValidate ref={formRef} onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <InvalidContext.Provider value={{ names: invalid, describedBy: errorId }}>
        {staff && (
          <div className="input-box">
            <label className="input-label" htmlFor={`${piHelp}-pi`}>Principal Investigator *</label>
            <input className="usa-input" id={`${piHelp}-pi`} type="text" required maxLength={200} value={pi}
              aria-invalid={piBad ? true : undefined} aria-describedby={piBad ? `${piHelp} ${errorId}` : piHelp}
              onChange={(e) => setPi(e.target.value)} />
          </div>
        )}
        <label className="input-box">
          <span className="input-label">SFA (your best guess)</span>
          <select value={sfa} onChange={(e) => setSfa(e.target.value)} className={"usa-select" + (sfa ? "" : " placeholder")}>
            <option value="">Choose</option>
            {[...SFAS, NOT_SURE].map((o) => <option key={o}>{o}</option>)}
          </select>
        </label>
        <IntakeFields values={values} setValues={setValues} />
        <AttachmentsStep items={attachments} setItems={setAttachments} />
        </InvalidContext.Provider>
        {error && <div id={errorId}><Message kind="error">{error}</Message></div>}
        <div className="form-actions submit-actions">
          <button type="submit" className="btn primary usa-button">Submit Work</button>
          <button type="button" className="btn usa-button usa-button--outline" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </section>
  );
}

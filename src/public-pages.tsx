// Pages reached without the demo menu: the student submission form (opened from the QR code), the QR code screen to
// put on a projector (VITE_STUDENT_QR), and the "Sign-in needed" page shown when nobody is signed in.
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { APP_TITLE, NOT_SURE, PROTOTYPE_TAG, SFAS } from "./config";
import { Icon, IntakeFields, Logo, Message, initialValues } from "./components";
import { FormError, fieldsIn, formatDate, isEmail } from "./logic";
import { SUBMITTED_MESSAGE, cleanedProposal } from "./pages";
import { Attachment, AttachmentsStep, uploadAttachments } from "./files";
import { isLive, submitProposal, useLatest, useLiveUpdates } from "./store";
import { PUBLIC_URL } from "./flags";

/** The student form's address (the QR code): under VITE_PUBLIC_URL when that is set, else this page's own address. */
export function submitUrl(): string {
  if (PUBLIC_URL) {
    const base = PUBLIC_URL.replace(/#.*$/, "");
    return `${/\.html?$/.test(base) || base.endsWith("/") ? base : base + "/"}#/submit`;
  }
  return `${location.origin}${location.pathname}#/submit`;
}

/** Nobody is signed in (demo features off, no sign-in wired in src/identity.ts, no VITE_DEFAULT_PERSON): show no
 * work at all, and say how to get in. */
export function SignedOutPage() {
  useEffect(() => { document.title = `Sign-in needed · ${APP_TITLE}`; }, []);
  return (
    <div className="public">
      <header className="public-bar usa-header"><p className="top-title"><Logo />{APP_TITLE}{PROTOTYPE_TAG && <span className="proto-tag">Prototype</span>}</p></header>
      <main className="public-main" id="main-content">
        <h1>Sign-in needed</h1>
        <p>This copy of the dashboard can't tell who you are yet, so it shows no work.</p>
        <p className="caption">
          For whoever runs this site: connect your sign-in in src/identity.ts, or set VITE_DEFAULT_PERSON to open it as one
          person (see .env.example).
        </p>
        <p><a href="#/submit">Submit Work</a> (the public form) works without signing in.</p>
      </main>
    </div>
  );
}

/** The phone form only sends: it never downloads proposals and keeps no live connection open.
 * (It reads the dropdown lists, a few KB.) Submissions wait in Intake for the core team. */
export function SubmitPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [sfa, setSfa] = useState("");
  const [values, setValues] = useState(() => initialValues(fieldsIn("proposal")));
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<{ id: number; title: string; problems: string[] } | null>(null);
  const [attachments, setAttachments] = useState<Attachment[]>([]);

  async function submit() {
    setSending(true);
    try {
      const missing = [!name.trim() && "Your name", !email.trim() && "Email"].filter(Boolean);
      if (missing.length) throw new FormError("Please fill in: " + missing.join(", "));
      if (!isEmail(email)) throw new FormError("Email doesn't look like an email address.");
      const created = await submitProposal(name.trim(), cleanedProposal(values), sfa || NOT_SURE, { "Submitter Email": email.trim() });
      const problems = await uploadAttachments(created.ID, name.trim(), attachments);
      setDone({ id: created.ID, title: String(created.Title), problems });
      setAttachments([]);
      setError(null);
    } catch (e) {
      const offline = !(e instanceof Error) || /fetch|network/i.test(e.message);
      setError(e instanceof FormError || !offline ? (e as Error).message : "Couldn't send your work. Check your connection and try again.");
    } finally {
      setSending(false);
    }
  }

  function another() {
    setDone(null);
    setSfa("");
    setValues(initialValues(fieldsIn("proposal")));
  }

  return (
    <div className="public">
      <header className="public-bar usa-header"><p className="top-title"><Logo />{APP_TITLE}{PROTOTYPE_TAG && <span className="proto-tag">Prototype</span>}</p></header>
      <main className="public-main">
        {done ? (
          <div className="card thanks">
            <div className="thanks-icon"><Icon name="check" size={36} /></div>
            <h1>Work Submitted</h1>
            <p>{SUBMITTED_MESSAGE}</p>
            <p className="caption">“{done.title}” is Work {done.id}. Once accepted, it appears in OSDI's Work Tracker.</p>
            {done.problems.length > 0 && <Message kind="warn">Some attachments weren't added: {done.problems.join(" ")}</Message>}
            <button className="btn primary usa-button" onClick={another}>Submit More Work</button>
          </div>
        ) : (
          <>
            <h1>Submit Work</h1>
            <p className="caption">
              This is a prototype. What you submit goes to the OSDI Core Team's intake queue right away. Only the fields marked * are required. Don't enter anything private.
            </p>
            {!isLive && <Message kind="info">Demo mode: what you submit is only saved on this device.</Message>}
            <form className="form" noValidate onSubmit={(e) => { e.preventDefault(); submit(); }}>
              <label className="input-box">
                <span className="input-label">Your name *</span>
                <input className="usa-input" type="text" value={name} maxLength={80} autoComplete="name" onChange={(e) => setName(e.target.value)} />
              </label>
              <label className="input-box">
                <span className="input-label">Email *</span>
                <input className="usa-input" type="email" value={email} maxLength={120} autoComplete="email" inputMode="email"
                  onChange={(e) => setEmail(e.target.value)} />
                <span className="help">So OSDI can follow up. Only the OSDI Core Team sees it.</span>
              </label>
              <label className="input-box">
                <span className="input-label">SFA (your best guess)</span>
                <select value={sfa} onChange={(e) => setSfa(e.target.value)} className={"usa-select" + (sfa ? "" : " placeholder")}>
                  <option value="">Choose</option>
                  {[...SFAS, NOT_SURE].map((o) => <option key={o}>{o}</option>)}
                </select>
              </label>
              <IntakeFields values={values} setValues={setValues} />
              <AttachmentsStep items={attachments} setItems={setAttachments} />
              {error && <Message kind="error">{error}</Message>}
              <button type="submit" className="btn primary big usa-button" disabled={sending}>
                {sending ? "Sending…" : "Submit Work"}
              </button>
            </form>
          </>
        )}
      </main>
    </div>
  );
}

export function QrPage() {
  const [image, setImage] = useState("");
  const url = submitUrl();
  useEffect(() => {
    QRCode.toDataURL(url, { width: 640, margin: 1, color: { dark: "#0b3d91" } }).then(setImage);
  }, [url]);
  useLiveUpdates();
  const latest = useLatest(6).data ?? [];
  return (
    <div className="public">
      <header className="public-bar usa-header">
        <a href="#/" className="back"><Icon name="dashboard" /> Back to the Dashboard</a>
        <p className="top-title"><Logo />{APP_TITLE}{PROTOTYPE_TAG && <span className="proto-tag">Prototype</span>}</p>
      </header>
      <main className="qr-main">
        <section className="card qr-card">
          <h1>Scan to Submit Work</h1>
          <p className="qr-purpose">
            <b>For demonstration:</b> this QR code shows the dashboard's live updates. Scan it, submit a work item from your
            phone, and watch it appear on the dashboard. NASA OSDI can also use it as a real way to collect submissions.
          </p>
          {image && <img src={image} alt={`QR code for ${url}`} className="qr" />}
          <a href={url} className="qr-url" target="_blank" rel="noreferrer">{url}</a>
        </section>
        <section className="card latest">
          <div className="card-title">
            Latest Submissions {isLive ? <span className="live-dot">Live</span> : <span className="caption">(demo mode: this device only)</span>}
          </div>
          <ol>
            {latest.map((p) => (
              <li key={p.ID} className="fade-in">
                <div className="latest-title">{String(p.Title)}</div>
                <div className="caption">#{p.ID} · {String(p["Principal Investigator"])} · {formatDate(p["Date Entered"])}</div>
              </li>
            ))}
          </ol>
        </section>
      </main>
    </div>
  );
}

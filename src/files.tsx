// FILES & LINKS: up to 10 per proposal, stored on the server (Supabase Storage, private) so they open from any
// computer. Files open through short-lived signed links. The database decides who may add or remove (see "FILES &
// LINKS" in schema.sql); this screen checks the same things first, plus the file's first bytes.
import { useRef, useState, useSyncExternalStore } from "react";
import { Message } from "./components";
import { Access, FormError, Proposal, canSee, formatDate, isCoreTeam, isEvaluator, isFinished, isPending, isProposer, isSubmitter, safeUrl } from "./logic";
import { ProposalFile, addFile, addLink, fileUrl, removeFile, useFiles } from "./store";
import type { Flash } from "./pages";

// Removing a file or link hides it at once and offers Undo for a few seconds; the real removal (storage and database)
// runs only when that note goes without Undo. The hidden ids live here, outside the page, so a row stays hidden if the
// person leaves the proposal and comes back before the removal has run.
const hidden = new Set<number>();
const listeners = new Set<() => void>();
let version = 0;
const changed = () => { version++; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const useHidden = () => { useSyncExternalStore(subscribe, () => version); return hidden; };

export const MAX_ITEMS = 10;
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
const TYPES: Record<string, { mime: string; magic: number[]; label: string }> = {
  pdf: { mime: "application/pdf", magic: [0x25, 0x50, 0x44, 0x46, 0x2d], label: "PDF" },                          // %PDF-
  doc: { mime: "application/msword", magic: [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], label: "Word" },    // OLE
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", magic: [0x50, 0x4b, 0x03, 0x04], label: "Word" }, // zip
  xls: { mime: "application/vnd.ms-excel", magic: [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], label: "Excel" },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", magic: [0x50, 0x4b, 0x03, 0x04], label: "Excel" },
};
export const ACCEPT = Object.keys(TYPES).map((x) => "." + x).join(",");
const extOf = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? "";

/** Check a file before uploading: an allowed extension, a content type that agrees with it, the size, and that its
 * first bytes really are that kind of file (an .exe renamed to .pdf is refused). Returns the content type to use. */
export async function checkFile(file: File): Promise<string> {
  const ext = extOf(file.name);
  const type = TYPES[ext];
  if (!type) throw new FormError(`"${file.name}" isn't an allowed type: PDF, Word (.doc, .docx) or Excel (.xls, .xlsx).`);
  if (file.type && file.type !== type.mime) {
    throw new FormError(`"${file.name}" says it's ${file.type}, but its name says .${ext}: the type and the extension must match.`);
  }
  if (!file.size) throw new FormError(`"${file.name}" is empty.`);
  if (file.size > MAX_FILE_BYTES) throw new FormError(`"${file.name}" is over 25 MB.`);
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (!type.magic.every((b, i) => head[i] === b)) {
    throw new FormError(`"${file.name}" doesn't look like a real ${type.label} file: its contents don't match .${ext}.`);
  }
  return type.mime;
}

export const formatBytes = (n: number | null) => n === null ? "" : n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB`
  : `${(n / 1024 / 1024).toFixed(1)} MB`;
const kindLabel = (f: { kind: string; name: string }) => (f.kind === "link" ? "LINK" : (TYPES[extOf(f.name)]?.label ?? "FILE").toUpperCase());

/** Open a file through a signed link that works for a couple of minutes (the tab opens at once, so it isn't blocked). */
async function openFile(f: ProposalFile) {
  if (f.kind === "link") { window.open(safeUrl(f.url) ?? "about:blank", "_blank", "noopener,noreferrer"); return; }
  const tab = window.open("about:blank", "_blank");
  try {
    const url = await fileUrl(f.path!);
    if (tab) { tab.opener = null; tab.location.href = url; } else location.href = url;
  } catch (e) {
    tab?.close();
    alert(e instanceof Error ? e.message : String(e));
  }
}

/** Who may add here: whoever submitted it (and the Core Team) while it's Pending; after intake its SFAs' managers and the Core Team. */
export function canAddFiles(person: string, p: Proposal, access: Access): boolean {
  if (isFinished(p)) return isCoreTeam(person);   // finished: view only, except for the Core Team
  if (isPending(p)) return isCoreTeam(person) || isSubmitter(person, p);   // the submitter, proposer or staff
  return isCoreTeam(person) || (isEvaluator(person) && canSee(person, p, access));
}

export function FilesSection({ proposal: p, person, access, flash }: {
  proposal: Proposal; person: string; access: Access; flash: Flash;
}) {
  const files = useFiles(p.ID, person);
  const gone = useHidden();
  const items = (files.data ?? []).filter((f) => !gone.has(f.id));
  const canAdd = canAddFiles(person, p, access);
  const proposer = isProposer(person);
  const [shared, setShared] = useState(false);
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const left = MAX_ITEMS - items.length;   // proposers see only part of the list: the database has the real count
  const full = !proposer && left <= 0;
  const FULL = `This work item already has ${MAX_ITEMS} items.`;
  const mine = items.filter((f) => f.added_by === person).length;
  const counter = !proposer ? `${items.length} of ${MAX_ITEMS}`
    : [mine && `${mine} added by you`, items.length - mine && `${items.length - mine} shared with you`].filter(Boolean).join(" · ");
  const canRemove = (f: ProposalFile) => isCoreTeam(person) || (f.added_by === person && !isFinished(p));

  async function upload(list: FileList | null) {
    if (!list?.length) return;
    setBusy(true);
    const problems: string[] = [];
    let added = 0;
    for (const file of Array.from(list)) {
      try {
        if (!proposer && added >= left) throw new FormError(`"${file.name}" wasn't added: a work item holds up to ${MAX_ITEMS} files and links.`);
        const mime = await checkFile(file);
        await addFile(p.ID, person, file, file.name, mime, shared);
        added++;
      } catch (e) {
        problems.push(e instanceof Error ? e.message : String(e));
      }
    }
    setError(problems.length ? problems.join(" ") : null);
    if (added) flash(`Added ${added} file${added === 1 ? "" : "s"}.`);
    if (input.current) input.current.value = "";
    setBusy(false);
  }
  async function link() {
    setBusy(true);
    try {
      if (!title.trim()) throw new FormError("Give the link a title.");
      if (!safeUrl(url.trim())) throw new FormError("A link must start with http:// or https://.");
      if (full) throw new FormError(FULL);
      const sent = { title, url };
      await addLink(p.ID, person, title.trim(), url.trim(), shared);
      flash(`Added the link "${sent.title.trim()}".`);
      // Clear only what was sent: anything typed while it saved is the next link, so keep it
      setTitle((now) => (now === sent.title ? "" : now));
      setUrl((now) => (now === sent.url ? "" : now));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  function remove(f: ProposalFile) {
    hidden.add(f.id);
    changed();
    const id = p.ID, actor = person;
    flash(`Removed “${f.name}”.`, "ok", {
      focus: true,   // the Remove button has gone with its row: focus moves to Undo
      undo: () => {
        hidden.delete(f.id);
        changed();
        // back on the restored row's Remove button, once it's drawn
        requestAnimationFrame(() => document.querySelector<HTMLElement>(`#files li[data-file="${CSS.escape(f.name)}"] .file-remove`)?.focus());
      },
      commit: () => {
        removeFile(id, f.id, actor)
          .catch((e) => flash(`Couldn't remove “${f.name}”: ${e instanceof Error ? e.message : String(e)}`, "error"))
          .finally(() => { hidden.delete(f.id); changed(); });
      },
    });
  }

  return (
    <section className="card detail-section files-section" id="files" data-nav="Files & Links">
      <div className="section-head">
        <h2>Files &amp; Links</h2>
        {counter && <span className="caption files-count">{counter}</span>}
      </div>
      {files.error && <Message kind="error">Couldn't load the files: {files.error.message}</Message>}
      {!items.length ? <p className="caption">No files or links yet.</p> : (
        <ul className="file-list">
          {items.map((f) => (
            <li key={f.id} data-file={f.name}>
              <span className={`file-type usa-tag ${f.kind === "link" ? "link" : extOf(f.name)}`} aria-hidden="true">{kindLabel(f)}</span>
              <div className="file-main">
                <button type="button" className="link-button file-name" onClick={() => openFile(f)}
                  title={f.kind === "link" ? f.url ?? "" : "Opens through a link that works for 2 minutes"}>{f.name}</button>
                <div className="caption">
                  {f.kind === "link" ? f.url : formatBytes(f.size)} · added by {f.added_by} on {formatDate(f.added_at.slice(0, 10))}
                  {f.shared && !proposer && <span className="file-shared"> · shared with the proposer</span>}
                </div>
              </div>
              {canRemove(f) && (
                <button type="button" className="btn-tertiary usa-button usa-button--unstyled file-remove" onClick={() => remove(f)} aria-label={`Remove ${f.name}`}>Remove</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canAdd && (
        <div className="file-add">
          {/* one row: add files, or a link's title, address and Add link */}
          <div className="file-add-row">
            <label className={"btn usa-button usa-button--outline file-pick" + (full ? " disabled" : "")} title={full ? FULL : undefined}>
              Add files…
              <input ref={input} type="file" multiple accept={ACCEPT} disabled={busy || full} onChange={(e) => upload(e.target.files)}
                aria-label="Add files (PDF, Word or Excel, up to 25 MB each)" title={full ? FULL : undefined} />
            </label>
            <div className="file-link-form">
              <input className="usa-input" type="text" placeholder="Link title" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Link title" />
              <input className="usa-input" type="url" placeholder="https://…" maxLength={500} value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Link address" />
              <span title={full ? FULL : undefined}>
                <button type="button" className="btn usa-button usa-button--outline" disabled={busy || full} onClick={link} title={full ? FULL : undefined}>Add link</button>
              </span>
            </div>
          </div>
          {!proposer && (
            <span className="share-check usa-checkbox">
              <input className="usa-checkbox__input" id={`share-${p.ID}`} type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />
              <label className="usa-checkbox__label" htmlFor={`share-${p.ID}`}>Share with the proposer</label>
            </span>
          )}
          {busy && <span className="caption">Uploading…</span>}
        </div>
      )}
      {error && <Message kind="error">{error}</Message>}
    </section>
  );
}

// --- On the submit forms: an optional Attachments step --------------------------------

export type Attachment = { kind: "file"; file: File; mime: string } | { kind: "link"; title: string; url: string };

/** Files and links picked before the proposal exists; they're added right after it's submitted. */
export function AttachmentsStep({ items, setItems }: { items: Attachment[]; setItems: (a: Attachment[]) => void }) {
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  async function pick(list: FileList | null) {
    const next = [...items];
    const problems: string[] = [];
    for (const file of Array.from(list ?? [])) {
      try {
        if (next.length >= MAX_ITEMS) throw new FormError(`Up to ${MAX_ITEMS} files and links.`);
        next.push({ kind: "file", file, mime: await checkFile(file) });
      } catch (e) {
        problems.push(e instanceof Error ? e.message : String(e));
      }
    }
    setItems(next);
    setError(problems.length ? problems.join(" ") : null);
    if (input.current) input.current.value = "";
  }
  function addOne() {
    if (!title.trim()) { setError("Give the link a title."); return; }
    if (!safeUrl(url.trim())) { setError("A link must start with http:// or https://."); return; }
    if (items.length >= MAX_ITEMS) { setError(`Up to ${MAX_ITEMS} files and links.`); return; }
    setItems([...items, { kind: "link", title: title.trim(), url: url.trim() }]);
    setTitle(""); setUrl(""); setError(null);
  }
  return (
    <fieldset className="form-section attachments-step">
      <legend>Attachments (optional)</legend>
      <p className="caption">Up to {MAX_ITEMS} files and links: PDF, Word or Excel, 25 MB each.</p>
      {items.length > 0 && (
        <ul className="file-list compact">
          {items.map((a, i) => (
            <li key={i}>
              <span className={`file-type usa-tag ${a.kind === "link" ? "link" : extOf(a.file.name)}`} aria-hidden="true">
                {a.kind === "link" ? "LINK" : TYPES[extOf(a.file.name)].label.toUpperCase()}</span>
              <span className="file-main">{a.kind === "link" ? `${a.title} (${a.url})` : `${a.file.name} · ${formatBytes(a.file.size)}`}</span>
              <button type="button" className="btn-tertiary usa-button usa-button--unstyled" onClick={() => setItems(items.filter((_, j) => j !== i))}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      <label className="btn usa-button usa-button--outline file-pick">
        Add files…
        <input ref={input} type="file" multiple accept={ACCEPT} onChange={(e) => pick(e.target.files)} aria-label="Attach files" />
      </label>
      <div className="file-link-form">
        <input className="usa-input" type="text" placeholder="Link title" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Link title" />
        <input className="usa-input" type="url" placeholder="https://…" maxLength={500} value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Link address" />
        <button type="button" className="btn usa-button usa-button--outline" onClick={addOne}>Add link</button>
      </div>
      {error && <Message kind="error">{error}</Message>}
    </fieldset>
  );
}

/** After submitting: add the picked attachments to the new proposal. Returns the problems, if any. */
export async function uploadAttachments(id: number, actor: string, items: Attachment[]): Promise<string[]> {
  const problems: string[] = [];
  for (const a of items) {
    try {
      if (a.kind === "file") await addFile(id, actor, a.file, a.file.name, a.mime, false);
      else await addLink(id, actor, a.title, a.url, false);
    } catch (e) {
      problems.push(e instanceof Error ? e.message : String(e));
    }
  }
  return problems;
}

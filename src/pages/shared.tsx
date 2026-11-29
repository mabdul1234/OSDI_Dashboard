// Shared by every page: the props each page gets, the toast ("flash") types, and the load-error message.
import { FormValues, Message } from "../components";
import { FormError, Value, cleanValue, fieldsIn } from "../logic";

/** A short note in the toast stack: "ok" for a completed save, "warn" for a save with a problem, "error" for one that
 * failed (errors stay until closed). */
export type FlashKind = "ok" | "warn" | "error";
/** A note with an Undo button (instead of asking first): `undo` puts things back; `commit` does the deferred work (a
 * file's removal) when the note goes without Undo: it times out, is closed, or the person changes. Each runs at most
 * once, and never both. `focus`: move focus to the Undo button (the control that was pressed has gone). */
export interface UndoNote { undo: () => void; commit?: () => void; focus?: boolean; label?: string }   // label: the button's text (Undo)
export type Flash = (message: string, kind?: FlashKind, undo?: UndoNote) => void;
export interface PageProps { person: string; flash: Flash }

export const PAGE_SIZE = 50;

export function errorText(e: unknown): string {
  return e instanceof FormError ? e.message : "Something went wrong saving: " + (e instanceof Error ? e.message : String(e));
}

export function LoadError({ error }: { error: Error | null }) {
  return error ? <Message kind="error">Can't reach the database: {error.message}</Message> : null;
}

export const SUBMITTED_MESSAGE = "Submitted — OSDI Core Team will review it in Intake.";

/** Turn the intake form's values into what we store. */
export function cleanedProposal(values: FormValues): Record<string, Value> {
  return Object.fromEntries(fieldsIn("proposal", undefined, values).map((f) => [f.name, cleanValue(f, values[f.name] ?? "")]));
}

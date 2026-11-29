// =====================================================================================================================
//  WHO IS USING THE APP - the one place where real sign-in plugs in
// =====================================================================================================================
//
// Every screen gets "the current person" from here (App.tsx calls useCurrentPerson() once and passes the name down).
// A person is a name, a key of PEOPLE in src/config.ts. Their role follows from that name:
//   - PEOPLE[name]         their title, what they see ("sees") and what they edit ("edits": evaluation | proposal)
//   - CORE_TEAM            who reviews Intake and makes gate decisions
//   - PERMISSION_ADMINS    who may open Lists and People & access
//   - the "access" setting the SFAs each manager manages (People & access page; starts from PEOPLE's "sees")
//
// TODAY (prototype): nobody signs in. In demo mode (VITE_DEMO_FEATURES on) the person menu's "viewing as" switcher
// picks the person, starting from VITE_DEFAULT_PERSON (or config.ts's DEFAULT_PERSON). With demo features off and no
// sign-in wired, the app opens as VITE_DEFAULT_PERSON if that is set (a kiosk or a read-mostly demo screen), and
// otherwise as nobody: it shows a "Sign-in needed" page and no work at all. That is the safe default.
//
// p_actor: every change the app saves goes through a database function in supabase/schema.sql (update_proposal,
// decide_intake, advance_stage, save_workflow, add_file, ...), and src/store passes the current person's name to it as
// `p_actor`. The functions check what that person may do, BUT THE NAME IS WHATEVER THE BROWSER SENDS: anyone with the
// anon key can call them as anyone. That is acceptable for a demo and not for real use. Wiring sign-in therefore has
// two halves:
//   1. Here: return the signed-in person's name from signedInPerson() (below).
//   2. In the database: stop trusting p_actor. Work the actor out from the verified token instead (with Supabase
//      Auth, auth.jwt() ->> 'email' looked up in a people table), revoke `execute ... to anon` and grant the functions
//      to `authenticated` only, and move the same rules into row-level security. schema.sql marks the spot ("NOTE:
//      this is demo-grade").
//
// HOW TO WIRE REAL SIGN-IN (pick one):
//   - Supabase Auth (SSO/SAML or email): in src/store/backend-live.ts the Supabase client already exists; after sign-in,
//     `db.auth.getSession()` gives the user's email. Map the email to a PEOPLE name (a table, or an `email` field on
//     each person in config.ts), resolve it once in src/main.tsx before the app renders, and return it here. Listen
//     to `db.auth.onAuthStateChange` and reload on sign-out. The anon key then rides with the user's JWT, so the
//     database can trust auth.jwt() (step 2 above).
//   - An OIDC provider (NASA's identity provider, Okta, Entra ID, ...): use a browser OIDC client (e.g. oidc-client-ts)
//     with the authorization-code + PKCE flow, read the ID token's email/username claim, map it to a PEOPLE name and
//     return it here. Hand the access token to Supabase (third-party auth) or to your API, so the database can
//     verify it too.
//   - A reverse proxy that signs people in (e.g. an auth gateway in front of the site that sets X-Forwarded-User or
//     X-Remote-User): a single-page app can't read request headers, so have the proxy answer a small endpoint (e.g.
//     GET /whoami -> {"name": "..."}) or inject the name into index.html; fetch it once in src/main.tsx before
//     rendering and return it here. The database must verify the same identity (the proxy forwards a signed token).
//   In each case: if signedInPerson() returns a name that isn't in PEOPLE, the person is treated as signed out.
// =====================================================================================================================
import { useState } from "react";
import { DEFAULT_PERSON, PEOPLE } from "./config";
import { DEMO_FEATURES } from "./flags";

/** >>> REAL SIGN-IN PLUGS IN HERE <<< The signed-in person's name (a key of PEOPLE in config.ts), or null when nobody
 * is signed in. Today nobody ever is. See the comment block above. */
export function signedInPerson(): string | null {
  return null;
}

const known = (name: string | null | undefined): string | null => (name && name in PEOPLE ? name : null);

/** VITE_DEFAULT_PERSON: who the app opens as when nobody is signed in (a kiosk or a demo screen). Must be a name in
 * PEOPLE; anything else is ignored. In demo mode it falls back to config.ts's DEFAULT_PERSON. */
const CONFIGURED_PERSON = known(import.meta.env.VITE_DEFAULT_PERSON?.trim());

/** The person the app opens as: the signed-in person; else (demo features, development builds only) ?as=<name> in the
 * address; else VITE_DEFAULT_PERSON; else, in demo mode only, config.ts's DEFAULT_PERSON. null = nobody (signed out). */
export function currentPerson(): string | null {
  const signedIn = known(signedInPerson());
  if (signedIn) return signedIn;
  if (DEMO_FEATURES) {
    // Dev only: ?as=<person name> opens the app as that person (for audits and screenshots per role)
    const as = import.meta.env.DEV && typeof location !== "undefined" ? new URLSearchParams(location.search).get("as") : null;
    return known(as) ?? CONFIGURED_PERSON ?? DEFAULT_PERSON;
  }
  return CONFIGURED_PERSON;
}

/** Can people switch who they are viewing as (the demo's person menu)? Only with demo features on and nobody signed
 * in. */
export const CAN_SWITCH_PERSON = DEMO_FEATURES;

/** The current person for the app, and (demo only) a way to switch to someone else. person null = nobody: the app
 * shows its "Sign-in needed" page. */
export function useCurrentPerson(): { person: string | null; switchTo: ((name: string) => void) | null } {
  const [person, setPerson] = useState(currentPerson);
  return { person, switchTo: CAN_SWITCH_PERSON && !known(signedInPerson()) ? setPerson : null };
}

// Where the shared, live data lives: a Supabase project, set from the environment (see .env.example):
//   VITE_SUPABASE_URL       the project's API URL, e.g. https://<ref>.supabase.co, or http://127.0.0.1:54321 for the
//                           local stack (`npx supabase start`)
//   VITE_SUPABASE_ANON_KEY  the project's anon (public) key
// Leave both unset to run in demo mode: an in-browser copy of the sample data (each visitor gets their own copy and
// nothing is shared; the app says so in a banner).
// The anon key is meant to be public: what it may do is limited by the rules in supabase/schema.sql. Never put the
// service-role key here (anything with a VITE_ prefix ends up in the browser).
export const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL ?? "").trim();
export const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? "").trim();
/** Is a database configured? If not, the app runs in demo mode. */
export const HAS_BACKEND = !!(SUPABASE_URL && SUPABASE_ANON_KEY);

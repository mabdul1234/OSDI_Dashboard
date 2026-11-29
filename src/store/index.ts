// THE DATA LAYER: everything the screens read and save goes through here. Two backends answer the same questions:
// backend-live.ts (Supabase) and backend-demo.ts (an in-browser copy of the sample data, when no database is set).
export * from "./types";
export * from "./backend-live";
export * from "./backend-demo";
export * from "./queries";
export * from "./prefs";

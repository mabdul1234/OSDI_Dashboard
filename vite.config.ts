import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

/** "true"/"false" (also 1/0, yes/no, on/off) as a boolean; anything else (or unset) is the default. */
function flag(value: string | undefined, fallback: boolean): boolean {
  const v = (value ?? "").trim().toLowerCase();
  if (["true", "1", "yes", "on"].includes(v)) return true;
  if (["false", "0", "no", "off"].includes(v)) return false;
  return fallback;
}

// Settings come from the environment or a .env file (see .env.example). The two feature switches are decided here,
// at build time, and written into the code as plain true/false, so a build with a feature off doesn't contain it at
// all (its code and words are dropped by the bundler).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");   // .env files, then the real environment (which wins)
  const hasBackend = !!(env.VITE_SUPABASE_URL?.trim() && env.VITE_SUPABASE_ANON_KEY?.trim());
  return {
    plugins: [react()],
    // Relative base so the same build works at a site's root or under a sub-path (e.g. /osdi-dashboard/).
    base: "./",
    define: {
      // Demo-only features: on by default only when no database is configured (the in-browser demo)
      __DEMO_FEATURES__: JSON.stringify(flag(env.VITE_DEMO_FEATURES, !hasBackend)),
      // The student QR code page: on by default
      __STUDENT_QR__: JSON.stringify(flag(env.VITE_STUDENT_QR, true)),
    },
  };
});

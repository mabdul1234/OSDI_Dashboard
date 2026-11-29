/// <reference types="vite/client" />

// The settings the app reads from the environment (see .env.example). All optional.
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_DEMO_FEATURES?: string;
  readonly VITE_STUDENT_QR?: string;
  readonly VITE_PUBLIC_URL?: string;
  readonly VITE_DEFAULT_PERSON?: string;
}
interface ImportMeta { readonly env: ImportMetaEnv }

// Decided in vite.config.ts from VITE_DEMO_FEATURES and VITE_STUDENT_QR (src/flags.ts reads them)
declare const __DEMO_FEATURES__: boolean;
declare const __STUDENT_QR__: boolean;

// FEATURE SWITCHES - set from the environment at build time (see .env.example and vite.config.ts).
// Both are plain true/false in the built code, so a build with a feature off doesn't contain it at all.

/** VITE_DEMO_FEATURES: the demo-only tools. The "viewing as" person switcher in the person menu, Reset demo data in
 * the gear, and in development builds the ?as=<person> and ?data=<fixture> address overrides. Default: on when no
 * database is configured (demo mode), off when one is. With it off, who the person is comes only from
 * src/identity.ts (where real sign-in plugs in). */
export const DEMO_FEATURES: boolean = __DEMO_FEATURES__;

/** VITE_STUDENT_QR: the Student QR code page (#/qr) and its links (the gear, the side menu). Default: on. The student
 * submission form it points to (#/submit) is always there. */
export const STUDENT_QR: boolean = __STUDENT_QR__;

/** VITE_PUBLIC_URL: the address people reach this app at, e.g. https://osdi.example.nasa.gov/ (the QR code points
 * there). Default: wherever the app is open now (this page's own address). */
export const PUBLIC_URL = (import.meta.env.VITE_PUBLIC_URL ?? "").trim();

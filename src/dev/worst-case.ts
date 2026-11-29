// DEV ONLY (break-ui): worst-case but realistic proposal data, swapped in at the data boundary with ?data=worst |
// empty | one | huge. The app then runs on the in-browser backend with this fixture, so the shared database is never
// touched. Values are plausible or sit at the limits the forms and database accept (text 200, long 4000, URL 500
// characters; a whole proposal under 30 KB; lists have no limit).
import type { Proposal } from "../logic";

const LONG_TITLE = // 200 characters, the form's limit
  "Cryogenic-to-ambient thermal switch qualification for the Habitable Worlds Observatory coronagraph instrument bench, including cross-center (GSFC/JPL/MSFC) integration, test and verification campaign";
const UNBREAKABLE = "Cryocooler/thermal-switch-integration-for-SmallSat-bus-v2.1-final-REVISED";
const LONG_DESCRIPTION = Array.from({ length: 22 }, (_, i) =>
  `Phase ${i + 1}: the team will mature the ${["detector", "readout", "cryocooler", "flight software", "optical bench"][i % 5]} subsystem from TRL ${3 + (i % 4)} to TRL ${4 + (i % 4)}, documenting the verification matrix, the interface control documents and the risk register at each step.`,
).join(" ").slice(0, 4000);
const NAMES = ["Aleksandra Wiśniewska-Kowalczyk", "Christopher Alexander Montgomery III", "J", "Đặng Thị Ngọc Hân", "王秀英",
  "Seán O'Brien-Ó Súilleabháin", "María José de la Cruz y Fernández", "Jo"];
const LONG_URL = "https://example.nasa.gov/sites/osdi/proposals/fy27/habitable-worlds/coronagraph/thermal-switch/pipr/2026-11-14/slides-v12-final-REVISED.pdf?version=12&download=1";

/** One worst case per row, spread across the first rows (what's on screen), as real data mixes them. */
function worsen(p: Proposal, i: number): Proposal {
  const q: Proposal = { ...p };
  switch (i % 10) {
    case 0: q.Title = LONG_TITLE; q["Principal Investigator"] = NAMES[0]; q.Capabilities = ["Flight software", "Communications",
      "Integration and test", "Optics", "Cryogenics", "Autonomy", "Small satellites", "Detectors", "Thermal", "Propulsion", "Ground systems", "Data science"]; break;
    case 1: q.Title = UNBREAKABLE; q["Principal Investigator"] = NAMES[1]; q["Working Budget"] = 1_284_500_000; q["Requested Budget"] = 999_999_999;
      q["Budget Used to Date"] = 1_300_000_000; break;
    case 2: q.Title = "X"; q["Principal Investigator"] = NAMES[2]; q.Description = ""; q["Partner Organizations"] = []; break;
    case 3: q.Title = "<script>alert(1)</script> & “Smart quotes” **not bold**"; q["Principal Investigator"] = NAMES[3];
      q["Status Notes"] = "Line one of the status\nLine two after a newline"; break;
    case 4: q.Title = "宇宙望遠鏡の熱制御システム – Thermal control for a space telescope"; q["Principal Investigator"] = NAMES[4];
      q.SFA = ["HITS", "TRaHP", "ASSET"]; break;
    case 5: q.Description = LONG_DESCRIPTION; q["Principal Investigator"] = NAMES[5]; q["Latest PIPR Slides"] = LONG_URL;
      q.Workforce = ["Brooke Tanaka", "Elena Petrova", "Olivia Grant", "Peter Novak", "Quinn Harper", "Aleksandra Wiśniewska-Kowalczyk",
        "Christopher Alexander Montgomery III", "Rosa Delgado", "Grant Holloway", "Marcus Lee", "Hannah Cole", "Tom Alvarez", "Lena Fischer", "Omar Haddad"]; break;
    case 6: q["Partner Organizations"] = ["Massachusetts Institute of Technology Lincoln Laboratory", "Johns Hopkins University Applied Physics Laboratory",
      "Jet Propulsion Laboratory", "University of Colorado Boulder Laboratory for Atmospheric and Space Physics"]; q["Principal Investigator"] = NAMES[6]; break;
    case 7: q["Working Budget"] = 0; q["Requested Budget"] = 0; q["Budget Used to Date"] = 0; q["Principal Investigator"] = NAMES[7]; break;
    case 8: for (const k of Object.keys(q)) if (!["ID", "Title", "Status", "Stage", "SFA", "Intake Decision", "Date Entered", "Last Updated",
      "Work Type", "Principal Investigator"].includes(k)) q[k] = Array.isArray(q[k]) ? [] : null; break; // every optional field missing
    case 9: q.Title = "Benachrichtigungseinstellungsverwaltungssystemmodernisierung"; q["Sponsor Area / Target"] = "Science Mission Directorate – Heliophysics Division – Living With a Star"; break;
  }
  return q;
}

/** Pending rows keep their submitter, so ?data=worst still shows QUEST Team's own Pending page; and one Pending row is a
 * staff member's own submission, so that page is covered too. */
function keepSubmitters(rows: Proposal[], seed: Proposal[]): Proposal[] {
  const out = rows.map((q, i) => (seed[i % seed.length]["Intake Decision"] === "Pending"
    ? { ...q, "Principal Investigator": seed[i % seed.length]["Principal Investigator"] } : q));
  const staff = out.findIndex((q) => q["Intake Decision"] === "Pending" && q["Principal Investigator"] !== "QUEST Team");
  if (staff >= 0) out[staff] = { ...out[staff], "Principal Investigator": "Dave Richardson", "Submitted By": "Dave Richardson" };
  return out;
}

export function worstCaseData(kind: string, seed: Proposal[]): Proposal[] | null {
  if (kind === "worst") return keepSubmitters(seed.map(worsen), seed);
  if (kind === "empty") return [];
  if (kind === "one") return seed.filter((p) => p["Intake Decision"] === "Accepted").slice(0, 1);
  if (kind === "huge") {
    return Array.from({ length: 1200 }, (_, i) => {
      const base = seed[i % seed.length];
      return worsen({ ...base, ID: i + 1, Title: `${String(base.Title)} (${i + 1})` }, i);
    });
  }
  return null;
}
export const DATA_KINDS = [["demo", "Demo data"], ["worst", "Worst case"], ["empty", "Empty"], ["one", "One"], ["huge", "1,200 rows"]] as const;

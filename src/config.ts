// SETTINGS - edit this file to change the tool (same idea as SECTION 1 of the Python prototype)

export const APP_TITLE = "OSDI Dashboard";
// The logo before the title (top left, and on the public pages): a file in public/brand. The NASA insignia is the file
// NASA's Horizon Design System ships (@nasa-hds/core); its use is governed by 14 CFR 1221, so confirm it with NASA OSDI
// before sharing the site outside the team. Set LOGO_FILE to "" to show no logo.
export const LOGO_FILE = "brand/nasa-logo.svg";
export const LOGO_ALT = "NASA";
// A "Prototype" tag beside the title, so nobody takes the demo for an official NASA system. Set false once NASA runs it.
export const PROTOTYPE_TAG = true;

// --- Strategic Focus Areas (portfolios) ---------------------------------------
// A proposal can be tagged to one or more SFAs when the core team accepts it at intake.
export const SFAS = ["HITS", "TRaHP", "ASSET"];
export const NOT_SURE = "Not sure - let OSDI route it"; // what a proposer picks if they don't know the SFA

// --- Status -------------------------------------------------------------------
// New submissions wait in Intake. Accepted ones become Active; Future Potential and Rejected go to the Archive.
export const PENDING_INTAKE = "Pending Intake";
/** The database's refusal when someone outside the Core Team tries to record a gate decision (advance_stage). */
export const GATE_CORE_ONLY = "Only the OSDI Core Team (Director, Chief Technologist, Chief Architect) can record a gate decision. You can still fill in this stage's other fields.";
export const PENDING_LABEL = "Pending OSDI review"; // how a pending proposal's status reads on screen
// Intake Decision: every submission starts Pending; the core team Accepts (delegates to SFAs) or Denies (to the Archive)
export const INTAKE_PENDING = "Pending", INTAKE_ACCEPTED = "Accepted", INTAKE_DENIED = "Denied";
export const STATUSES = ["Active", "Completed", "Future Potential", "Rejected"];   // as shown on the Dashboard
export const STATUS_CHOICES = ["Active", "Future Potential", "Rejected"];          // what can be set by hand
export const ARCHIVED_STATUSES = ["Future Potential", "Rejected"];                 // these need an Archive Reason
export const CLOSED_STATUSES = [...ARCHIVED_STATUSES, "Completed"];                // in the Archive, out of the Tracker
// Recording the Outcome at the last stage finishes the proposal: "Not selected" rejects it, every other outcome
// completes it ("Other" needs Outcome Notes)
export const NOT_SELECTED = "Not selected";
export const OTHER_OUTCOME = "Other";

// --- The workflow: OSDI's stages ------------------------------------------------
// OSDI defines its own stages on the Workflow page (stored in the database, the same for everyone; each save is a new
// version). DEFAULT_WORKFLOW is where it starts: Dave Richardson's description of OSDI's generic workflow.
//   decision   what the stage ends with: "gate" (Approved / Approved with conditions / Deferred / Rejected; approving
//              records the Approved Budget), "evaluation" (Proceed / Future Potential / Rejected), or none
//   fields     what the stage asks for, in fill order. "required" ones count toward "x of y filled" and Next step;
//              "suggested" ones are shown but don't hold it up. pipr: only when Goes to PIPR is Yes.
//              (A field that doesn't apply to the proposal, like CML on technology work or FY27 Use Case Focus off
//              HITS, is left out automatically.)
//   workTypes  only these work types go through the stage (null = all); for the others it's "Not applicable"
// The first stage is the intake decision. Requirements are guidance: "Advance anyway" with a reason is always there,
// except at a decision, which has to be made.
export type StageDecision = "none" | "gate" | "evaluation";
export interface StageField { name: string; required: boolean; pipr?: boolean }
export interface StageDef {
  id: string;              // stays the same when the stage is renamed or moved
  name: string;
  about: string;
  decision: StageDecision;
  fields: StageField[];
  workTypes: string[] | null;
  intake?: boolean;        // the first stage: the core team's intake decision
}
export interface WorkflowDef { version: number; stages: StageDef[]; updatedBy?: string | null; updatedAt?: string | null }

const req = (...names: string[]): StageField[] => names.map((name) => ({ name, required: true }));
const sug = (...names: string[]): StageField[] => names.map((name) => ({ name, required: false }));
export const DEFAULT_WORKFLOW: WorkflowDef = {
  version: 1,
  stages: [
    { id: "idea-generation", name: "Idea Generation", intake: true, decision: "none", fields: [], workTypes: null,
      about: "A new idea comes in and the OSDI Core Team decides at intake whether to take it on, and which SFAs it goes to." },
    { id: "idea-evaluation", name: "Idea Evaluation", decision: "evaluation", workTypes: null,
      about: "The SFA works the idea up: sponsor, role, maturity, demand. It ends with a decision: Proceed, Future Potential or Rejected.",
      fields: [...req("Sponsor Area / Target", "AO or Directed", "GSFC Role", "Lead Scientist", "Capabilities"),
        ...sug("Skills Needed"), ...req("TRL", "CML", "Push/Pull"), ...sug("Implementation Importance", "FY27 Use Case Focus")] },
    { id: "concept-development", name: "Concept Development", decision: "none", workTypes: null,
      about: "The concept takes shape: budget, schedule, team and risks. The governance path (authorization, PIPR) is decided here.",
      fields: [...req("Authorization Path", "Working Budget", "Budget Source", "Planned Start", "Planned Delivery"), ...sug("Risks"),
        ...req("Project Manager (Formulation)"), ...sug("Mission Systems Engineer", "Workforce", "Milestone"), ...req("Goes to PIPR"),
        { name: "PIPR Presenter", required: true, pipr: true }, { name: "Latest PIPR Slides", required: true, pipr: true },
        { name: "Latest Staffing Table", required: true, pipr: true }] },
    { id: "sanctioning", name: "Sanctioning / Approval", decision: "gate", workTypes: null,
      about: "The OSDI Core Team sets its priority and the work is sanctioned (approved). Approving records the Approved Budget.",
      fields: req("OSDI Priority") },
    { id: "execution", name: "Execution", decision: "none", workTypes: null,
      about: "The work is carried out: the implementation lead, risks, spending and any approval conditions are tracked.",
      fields: [...req("Project Manager (Implementation)"), ...sug("Risk Notes", "Budget Used to Date", "Conditions Resolved")] },
    { id: "completion", name: "Completion / Delivery", decision: "none", workTypes: null,
      about: "How it ended. Recording the Outcome finishes the work item: Not selected rejects it, any other outcome completes it.",
      fields: [...req("Outcome"), ...sug("Outcome Notes")] },
  ],
};
/** How a stage reads everywhere ("3 - Concept Development"), from its place in the workflow. */
export const stageLabel = (no: number, name: string) => `${no} - ${name}`;

// Values that still count as "not filled in"
export const NOT_YET_VALUES = ["Not yet determined"];

// --- Work types, and which maturity scale each one uses -----------------------
export const WORK_TYPES = [
  "Strategic Initiative", "Technology Development", "Mission Concept Development", "Technology Transfer",
  "Study", "Capability Investment", "Portfolio Operations", "Communications",
];
export const TRL_WORK = ["Technology Development", "Capability Investment", "Technology Transfer"]; // Technology Readiness Level
export const CML_WORK = ["Mission Concept Development", "Study"];                                    // Concept Maturity Level
export const TECHNOLOGY_WORK = ["Technology Development", "Capability Investment", "Technology Transfer"]; // Chief Technologist's view
export const MISSION_WORK = ["Mission Concept Development"];                                         // Chief Architect's view

// Does this kind of work usually go to a Pre-Implementation Project Review? Filled in when intake accepts it.
export const PIPR_DEFAULTS: Record<string, string> = {
  "Strategic Initiative": "No", "Technology Development": "Maybe", "Mission Concept Development": "Yes",
  "Technology Transfer": "No", "Study": "Maybe", "Capability Investment": "No", "Portfolio Operations": "No",
  "Communications": "No",
};

// --- Fixed choices --------------------------------------------------------------
export const AO_OR_DIRECTED = ["AO (competed)", "Directed", "Internally funded"];
export const PUSH_PULL = ["Strong pull", "Weak pull", "Weak push", "Strong push"]; // most to least sponsor demand
export const IMPORTANCE = ["High", "Medium", "Low"];
export const LEVELS_1_TO_9 = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];
export const YES_NO_MAYBE = ["Yes", "No", "Maybe"];
export const AUTHORIZATION_PATHS = ["Not yet determined", "SFA-only", "Sanction required", "IRAD portfolio"];
export const GATE_DECISIONS = ["None yet", "Approved", "Approved with conditions", "Deferred", "Rejected", "Proceed", "Future Potential"];
// What a gate stage can decide: the first two advance, Deferred stays, Rejected moves it to the Archive
export const GATE_CHOICES = ["Approved", "Approved with conditions", "Deferred", "Rejected"];
// What an evaluation decision can be: Proceed advances, Future Potential and Rejected move it to the Archive
export const EVALUATION_CHOICES = ["Proceed", "Future Potential", "Rejected"];
export const OUTCOMES = ["Proposal submitted", "Selected", "Not selected", "Report delivered", "Technology transferred", "Other"];

// --- Lists people can add to (on the Lists page) --------------------------------
// These are starting lists. Several are placeholders until Goddard / Dave supply the real ones.
export const DEFAULT_LISTS = {
  "Sponsor Areas": ["Heliophysics", "Lunar", "Planetary", "Astrophysics", "Earth Science", "Human Exploration",
    "Space Communications", "Technology Demonstration"],
  "GSFC Roles": ["Study Lead", "Concept Development", "Mission Lead", "Instrument Provider", "Technology Provider",
    "Science Lead", "Systems Engineering", "Partner / Contributor"],
  "Partner Organizations": ["Jet Propulsion Laboratory", "Applied Physics Laboratory", "Southwest Research Institute",
    "Massachusetts Institute of Technology", "Lockheed Martin", "Northrop Grumman", "BAE Systems"],
  "Budget Sources": ["IRAD", "B&P", "HQ Direct", "Project Direct", "To be determined"],
  "Capabilities": ["Optics", "Detectors", "Flight software", "Autonomy", "Communications", "Small satellites",
    "Cryogenics", "Robotics / ISAM", "Data science / AI", "Integration and test"],
  "Skills": ["Systems engineering", "Optical design", "Electrical engineering", "Mechanical design", "Thermal",
    "Flight software", "Science data analysis", "Mission design", "Cost estimating", "Project management"],
  "Risks": ["Technical", "Schedule", "Cost", "Staffing", "Partner dependency", "Facility availability", "Sponsor funding"],
  "Milestones": ["Concept defined", "SFA work-up complete", "PIPR held", "Proposal submitted", "Selection decision",
    "Kickoff", "Midterm review", "Final delivery"],
  "Employees": ["Alex Rivera", "Brooke Tanaka", "Carlos Mendes", "Dana Whitfield", "Elena Petrova", "Farah Qureshi",
    "Grant Holloway", "Hiro Nakamura", "Imani Brooks", "Jonah Feld", "Kara Lindqvist", "Luis Ortega", "Maya Chen",
    "Nikhil Rao", "Olivia Grant", "Peter Novak", "Quinn Harper", "Rosa Delgado", "Sam Okafor", "Tessa Byrne"],
  "Use Case Foci": ["Ultra-precise resolution via aperture architectures", "Planetary sensing and detection of life",
    "Onboard autonomous decision making (ASTRA)", "Lunar robotic targeting and execution (ISAM)", "Not applicable"],
};
export type ListName = keyof typeof DEFAULT_LISTS;
export const LIST_NOTES: Partial<Record<ListName, string>> = {
  "Sponsor Areas": "Goddard to provide the official list.",
  "GSFC Roles": "Goddard to provide the official list.",
  "Partner Organizations": "From Dave.",
  "Capabilities": "Ask Dave for the list.",
  "Skills": "Ask Dave for the list.",
  "Risks": "Ask Dave for the list.",
  "Milestones": "Ask Dave for the list.",
  "Employees": "Used for the lead scientist, project managers, the MSE, the PIPR presenter and the workforce. Dave to give a candidate list.",
  "Use Case Foci": "The four FY27 use case foci (HITS).",
};

// --- Colors -------------------------------------------------------------------
// "solid" for charts, "tint" for bubble fills, "ink" for the text on a bubble.
export interface Tone { solid: string; tint: string; ink: string }
// Colours are the Navy Blueprint tone tokens: every tone has the same lightness and chroma, so none
// shouts louder. solid = marks (4:1 on white), tint = background, ink = text on the tint (7:1 or more).
export const TONES: Record<string, Tone> = {
  blue: { solid: "var(--info-solid)", tint: "var(--info-bg)", ink: "var(--info-text)" },
  green: { solid: "var(--ok-solid)", tint: "var(--ok-bg)", ink: "var(--ok-text)" },
  red: { solid: "var(--error-solid)", tint: "var(--error-bg)", ink: "var(--error-text)" },
  yellow: { solid: "var(--caution-solid)", tint: "var(--caution-bg)", ink: "var(--caution-text)" },
  amber: { solid: "var(--warn-solid)", tint: "var(--warn-bg)", ink: "var(--warn-text)" },
  grey: { solid: "var(--neutral-solid)", tint: "var(--neutral-bg)", ink: "var(--neutral-text)" },
  purple: { solid: "var(--done-solid)", tint: "var(--done-bg)", ink: "var(--done-text)" },
  slate: { solid: "var(--slate-solid)", tint: "var(--slate-bg)", ink: "var(--slate-text)" },
};
// SFAs are names, not states: one calm tone for all three, so red and green only ever mean a status
export const SFA_TONES: Record<string, string> = { HITS: "slate", TRaHP: "slate", ASSET: "slate" };
export const STATUS_TONES: Record<string, string> = {
  Active: "blue", Completed: "purple", "Future Potential": "green", Rejected: "red", [PENDING_INTAKE]: "amber",
};

// --- Strategic scorecard (Dave's rubric) ------------------------------------------
// Each criterion is scored 1-5. The Strategic Score is their average: 4 and up is green, 3 to 4 yellow, under 3 red.
export interface Criterion { key: string; name: string; domain: string; question: string; anchors: string[] } // anchors[0] = score 5
export const SCORE_DOMAINS = [
  { name: "A - Strategic Alignment and Value", question: "Does this work belong here, and does it matter?" },
  { name: "B - Technical Approach", question: "Can they do it, and do they know what they are doing?" },
  { name: "C - Comparative Factors", question: "Why this, why GSFC, and why at this resource level?" },
];
export const SCORE_CRITERIA: Criterion[] = [
  { key: "A1", name: "GSFC Strategic Priority", domain: SCORE_DOMAINS[0].name,
    question: "Does it advance a defined HITS pillar and a named FY27 use case focus? Is the sub-pillar claim accurate, and is the use case connection explicit or inferred?",
    anchors: ["Directly and explicitly advances a named FY27 use case focus with a credible architecture claim",
      "Clearly advances the pillar; use case connection is strong but not fully explicit",
      "Advances the pillar in general terms; use case connection requires interpretation",
      "Tangential pillar connection; use case alignment is weak or absent",
      "Does not credibly advance the pillar or any named use case focus"] },
  { key: "A2", name: "Impact / Infusion / Return on Investment", domain: SCORE_DOMAINS[0].name,
    question: "What is the downstream value? Is there a credible mission infusion path? Does it serve multiple missions, domains or customers, or just one?",
    anchors: ["Clear infusion path to multiple missions or domains; broad downstream applicability documented",
      "Credible infusion path to at least one mission or program; applicability beyond single use documented",
      "Infusion path asserted but not documented; applicability claim is general",
      "Narrow applicability; single mission or single use case with no broader claim",
      "No infusion path identified; downstream value unclear"] },
  { key: "A3", name: "Pull Signal Strength", domain: SCORE_DOMAINS[0].name,
    question: "Is there a named mission, program, customer, collaborator or deadline creating urgency for FY27? Is the pull documented or asserted?",
    anchors: ["Named external customer or program with documented requirement; competing teams or closing window creates FY27 urgency",
      "Named program or collaboration with credible urgency argument; pull is real but not formally documented",
      "Program or use case cited but no named contact or formal requirement; urgency is asserted",
      "General future demand cited; no specific program, customer or deadline named",
      "Push only; no pull signal of any kind"] },
  { key: "A4", name: "Use Case Alignment", domain: SCORE_DOMAINS[0].name,
    question: "Does it clearly serve one of the four FY27 use case foci, and did it respond to the directed use case scope rather than something adjacent?",
    anchors: ["Explicitly addresses a named use case focus; framing is direct and specific",
      "Strong connection to a named use case; not written to it, but the connection is clear",
      "Moderate connection; addresses the use case area but scope is broader or narrower than the focus",
      "Weak connection; use case relevance requires significant interpretation",
      "No credible connection to any named FY27 use case focus"] },
  { key: "B1", name: "Technical Feasibility and Risk", domain: SCORE_DOMAINS[1].name,
    question: "Is the technical approach credible? Are key risks identified, with a mitigation strategy? Is the TRL appropriate for IRAD investment?",
    anchors: ["Technically credible approach with identified risks and mitigation; TRL appropriate; no fundamental feasibility concerns",
      "Credible approach; risks identified; minor feasibility questions that do not threaten the investment",
      "Approach is plausible but risks are under-identified or under-addressed; feasibility questions are present",
      "Significant gaps or unacknowledged risks; feasibility is uncertain",
      "Technical approach is not credible or is insufficiently developed to assess"] },
  { key: "B2", name: "Workplan, Milestones and Maturation Path", domain: SCORE_DOMAINS[1].name,
    question: "Is there a clear, realistic workplan with defined milestones, a credible path to flight, deployment or the next stage, and measurable deliverables?",
    anchors: ["Clear workplan with specific milestones and measurable deliverables; maturation path to flight or deployment is explicit and credible",
      "Clear workplan; milestones defined; maturation path present but not fully detailed",
      "Workplan present but milestones are vague; maturation path is asserted rather than defined",
      "Workplan is incomplete or unrealistic; maturation path is absent or implausible",
      "No credible workplan or maturation path"] },
  { key: "B3", name: "Architecture Layer Coverage", domain: SCORE_DOMAINS[1].name,
    question: "Does it advance the technology-stack layer HITS assigned it? Is that layer otherwise uncovered in the portfolio, or shared with another work item?",
    anchors: ["Sole occupant of an assigned layer; layer is critical path; no substitute exists in the portfolio",
      "Primary occupant of an assigned layer; another work item touches it but this one advances it most directly",
      "Shared layer; contribution is meaningful but not uniquely necessary",
      "Layer assignment is inferred rather than explicit; may belong to a different layer",
      "Does not credibly advance any identified architecture layer"] },
  { key: "C1", name: "Why GSFC", domain: SCORE_DOMAINS[2].name,
    question: "Why is GSFC uniquely positioned to lead this? What facilities, heritage, expertise or partnerships can't be replicated elsewhere, and is the case explicit?",
    anchors: ["Unique GSFC capability, facility or institutional position that cannot be replicated; case is explicit and specific",
      "Strong GSFC positioning with specific assets named; GSFC is clearly best positioned",
      "GSFC positioning is asserted but not specifically distinguished from what others could do",
      "GSFC rationale is generic; no differentiating capability or asset named",
      "No credible GSFC-specific rationale; work could be done anywhere"] },
  { key: "C2", name: "Resource Utilization", domain: SCORE_DOMAINS[2].name,
    question: "Is the requested resource level well-justified relative to scope? Is the team sized correctly, and are resources tied to deliverables?",
    anchors: ["Resource request is well-calibrated to scope; team appropriately sized; resource-to-deliverable mapping is explicit",
      "Resource request is reasonable; minor questions about sizing or allocation",
      "Resource request is plausible but justification is thin; team sizing questions present",
      "Appears over- or under-scoped relative to deliverables; justification is weak",
      "Not credibly justified; significant mismatch between request and scope"] },
];
export const scoreField = (key: string) => `Score ${key}`;

// --- Fields: every attribute that describes a proposal ------------------------
// group "proposal"   = filled in by the proposer on the intake form; editable by them only while it's in Intake.
//                      After that, OSDI maintains the `osdiMaintains` ones; the rest (title, description and the
//                      requested budget and dates) stay as the record of what was asked for
// group "evaluation" = filled in by OSDI (evaluators who can see the proposal)
// group "intake"     = recorded by the intake decision, read-only
// group "system"     = set automatically (e.g. Approved Budget at a gate approval), read-only
// section            = where it appears on the proposal page
// list               = options come from an editable list; options = fixed choices
// appliesTo          = only shown for these work types
// forSfa             = only shown when the proposal is tagged to this SFA
// coreOnly           = only the OSDI core team can change it
// osdiMaintains      = a proposer field OSDI keeps up to date after intake (e.g. TRL rises as the work matures)
// internal           = OSDI's internal review data: hidden from proposers
// coreOnlyView       = only the OSDI core team can see it
// A section can mix groups: each field is still edited only by its own group.
// sfaRank = one whole number per SFA the proposal is tagged to, stored as {"HITS": 2, "ASSET": 5};
// each SFA's manager sets only their own
export type FieldType = "text" | "long" | "choice" | "multi" | "money" | "number" | "date" | "url" | "email" | "score" | "sfaRank";
export type Group = "proposal" | "evaluation" | "intake" | "system";
export interface Field {
  name: string;
  type: FieldType;
  group: Group;
  section: string;
  required?: boolean;
  options?: string[];
  list?: ListName;
  appliesTo?: string[];
  forSfa?: string;
  coreOnly?: boolean;
  osdiMaintains?: boolean;
  internal?: boolean;
  coreOnlyView?: boolean;
  allowOther?: boolean;   // a choice that also takes a typed value (e.g. a lead scientist who isn't in Employees)
  help?: string;
}

// Gate decisions that approve a budget: setting one records Approved Budget = Working Budget at that stage
export const GATE_APPROVALS = ["Approved", "Approved with conditions"];
// Requested values (the proposer's) and the working/planned values OSDI refines from them, shown side by side
export const BUDGET_PAIRS = [
  { label: "Budget", requested: "Requested Budget", working: "Working Budget", approved: "Approved Budget" },
  { label: "Start", requested: "Requested Start", working: "Planned Start" },
  { label: "Delivery", requested: "Requested Delivery", working: "Planned Delivery" },
];

export const SECTIONS = ["Overview", "Scope and Budget", "Strategic Importance", "Status and Outcome", "Team and Staffing", "Intake"];

export const FIELDS: Field[] = [
  // Overview (from the proposer)
  { name: "Title", type: "text", group: "proposal", section: "Overview", required: true },
  { name: "Description", type: "long", group: "proposal", section: "Overview", required: true },
  { name: "Work Type", type: "choice", group: "proposal", osdiMaintains: true, section: "Overview", required: true, options: WORK_TYPES },
  { name: "Sponsor Area / Target", type: "choice", group: "proposal", osdiMaintains: true, section: "Overview", list: "Sponsor Areas" },
  { name: "AO or Directed", type: "choice", group: "proposal", osdiMaintains: true, section: "Overview", options: AO_OR_DIRECTED,
    help: "AO = competed announcement of opportunity. Internally funded = work an SFA is paying to get done." },
  { name: "GSFC Role", type: "multi", group: "proposal", osdiMaintains: true, section: "Overview", list: "GSFC Roles", help: "Pick every role Goddard has." },
  { name: "Partner Organizations", type: "multi", group: "proposal", osdiMaintains: true, section: "Overview", list: "Partner Organizations" },
  { name: "Lead Scientist", type: "choice", group: "proposal", osdiMaintains: true, section: "Overview", list: "Employees",
    allowOther: true, help: "Pick from the list or type a name." },
  // Scope and budget: the proposer's request, then OSDI's working numbers (Concept Development refines them)
  { name: "Requested Budget", type: "money", group: "proposal", section: "Scope and Budget" },
  { name: "Suggested Budget Source", type: "choice", group: "proposal", section: "Scope and Budget", list: "Budget Sources",
    help: "Your best guess. OSDI decides the budget source." },
  { name: "Requested Start", type: "date", group: "proposal", section: "Scope and Budget" },
  { name: "Requested Delivery", type: "date", group: "proposal", section: "Scope and Budget", help: "When the work would be delivered (end date)." },
  { name: "Working Budget", type: "money", group: "evaluation", section: "Scope and Budget",
    help: "OSDI's current estimate. Copied from the requested budget at intake." },
  { name: "Budget Source", type: "choice", group: "evaluation", section: "Scope and Budget", list: "Budget Sources" },
  { name: "Planned Start", type: "date", group: "evaluation", section: "Scope and Budget" },
  { name: "Planned Delivery", type: "date", group: "evaluation", section: "Scope and Budget" },
  { name: "Budget Used to Date", type: "money", group: "evaluation", section: "Scope and Budget" },
  { name: "Approved Budget", type: "money", group: "system", section: "Scope and Budget",
    help: "The Working Budget when a gate last approved it." },
  { name: "Approved At Stage", type: "text", group: "system", section: "Scope and Budget" },
  { name: "TRL", type: "choice", group: "proposal", osdiMaintains: true, section: "Scope and Budget", options: LEVELS_1_TO_9, appliesTo: TRL_WORK,
    help: "Technology Readiness Level, 1 (basic principles) to 9 (flight proven)." },
  { name: "CML", type: "choice", group: "proposal", osdiMaintains: true, section: "Scope and Budget", options: LEVELS_1_TO_9, appliesTo: CML_WORK,
    help: "Concept Maturity Level, 1 (cocktail-napkin idea) to 9 (implementation ready)." },
  { name: "Capabilities", type: "multi", group: "proposal", osdiMaintains: true, section: "Scope and Budget", list: "Capabilities" },
  { name: "Skills Needed", type: "multi", group: "proposal", osdiMaintains: true, section: "Scope and Budget", list: "Skills" },
  // Strategic importance (OSDI)
  { name: "SFA Priority", type: "sfaRank", group: "evaluation", section: "Strategic Importance", internal: true,
    help: "Optional. Each SFA ranks its own active work items 1…n (1 = most important); OSDI ranks from those." },
  { name: "OSDI Priority", type: "number", group: "evaluation", section: "Strategic Importance", coreOnly: true, internal: true,
    help: "Overall OSDI ranking, set by the Chief Architect and Chief Technologist: 1 = most important." },
  { name: "Push/Pull", type: "choice", group: "evaluation", section: "Strategic Importance", options: PUSH_PULL,
    help: "Strong pull: a sponsor is asking for it now. Weak pull: someone may want it. Strong push: will demonstrate importance to someone. Weak push: little demand yet." },
  { name: "Implementation Importance", type: "choice", group: "evaluation", section: "Strategic Importance", options: IMPORTANCE, internal: true },
  { name: "FY27 Use Case Focus", type: "choice", group: "evaluation", section: "Strategic Importance", list: "Use Case Foci", forSfa: "HITS", internal: true },
  ...SCORE_CRITERIA.map((c): Field => ({ name: scoreField(c.key), type: "score", group: "evaluation", section: "Strategic Importance", internal: true })),
  // Status and workflow (OSDI)
  { name: "SFA", type: "multi", group: "evaluation", section: "Status and Outcome", options: SFAS, help: "Every SFA this work belongs to." },
  { name: "Status", type: "choice", group: "evaluation", section: "Status and Outcome", required: true, options: STATUS_CHOICES,
    help: "Completed is set by recording the Outcome at the last stage." },
  // The Stage moves only through the Workflow (one step at a time, or sent back), so it isn't edited here
  // (its choices are OSDI's workflow stages, which live in the database: see DEFAULT_WORKFLOW)
  { name: "Stage", type: "choice", group: "system", section: "Status and Outcome", required: true, options: [] },
  { name: "Status Notes", type: "long", group: "evaluation", section: "Status and Outcome" },
  { name: "Milestone", type: "choice", group: "evaluation", section: "Status and Outcome", list: "Milestones", help: "The latest milestone reached." },
  { name: "Risks", type: "multi", group: "evaluation", section: "Status and Outcome", list: "Risks", internal: true },
  { name: "Risk Notes", type: "long", group: "evaluation", section: "Status and Outcome", internal: true },
  { name: "Authorization Path", type: "choice", group: "evaluation", section: "Status and Outcome", options: AUTHORIZATION_PATHS },
  // Decided only at a gate stage in the Workflow section (which records the Approved Budget), so read-only here
  { name: "Last Gate Decision", type: "choice", group: "system", section: "Status and Outcome", options: GATE_DECISIONS },
  { name: "Conditions", type: "long", group: "evaluation", section: "Status and Outcome", internal: true },
  { name: "Archive Reason", type: "text", group: "evaluation", section: "Status and Outcome" },
  { name: "Evaluator Notes", type: "long", group: "evaluation", section: "Status and Outcome", internal: true },
  { name: "Outcome", type: "choice", group: "evaluation", section: "Status and Outcome", options: OUTCOMES,
    help: "How it ended, recorded at the last stage. It finishes the work item; \"Other\" needs Outcome Notes." },
  { name: "Outcome Notes", type: "long", group: "evaluation", section: "Status and Outcome",
    help: "What happened. Required when the Outcome is \"Other\"." },
  { name: "Conditions Resolved", type: "choice", group: "evaluation", section: "Status and Outcome", options: ["Yes", "No", "Not applicable"],
    internal: true, help: "Have the conditions of an \"Approved with conditions\" decision been met?" },
  // Team and staffing (OSDI; internal)
  { name: "Project Manager (Formulation)", type: "choice", group: "evaluation", section: "Team and Staffing", list: "Employees", internal: true },
  { name: "Project Manager (Implementation)", type: "choice", group: "evaluation", section: "Team and Staffing", list: "Employees", internal: true },
  { name: "Mission Systems Engineer", type: "choice", group: "evaluation", section: "Team and Staffing", list: "Employees", internal: true,
    help: "The MSE performs the architecture definition function." },
  { name: "Workforce", type: "multi", group: "evaluation", section: "Team and Staffing", list: "Employees", internal: true,
    help: "Everyone who will work on it." },
  { name: "Goes to PIPR", type: "choice", group: "evaluation", section: "Team and Staffing", options: YES_NO_MAYBE, internal: true,
    help: "Pre-Implementation Project Review with center leadership. Larger efforts go; small tasks usually don't." },
  { name: "PIPR Presenter", type: "choice", group: "evaluation", section: "Team and Staffing", list: "Employees", internal: true },
  { name: "Latest PIPR Slides", type: "url", group: "evaluation", section: "Team and Staffing", internal: true,
    help: "An http:// or https:// link." },
  { name: "Latest Staffing Table", type: "url", group: "evaluation", section: "Team and Staffing", internal: true,
    help: "An http:// or https:// link." },
  // Intake (recorded by the core team's decision)
  { name: "Suggested SFA", type: "text", group: "intake", section: "Intake", help: "The proposer's best guess." },
  { name: "Submitter Email", type: "email", group: "intake", section: "Intake", coreOnlyView: true },
  { name: "Intake Decision", type: "text", group: "intake", section: "Intake" },
  { name: "Intake Decided By", type: "text", group: "intake", section: "Intake", internal: true },
  { name: "Intake Date", type: "date", group: "intake", section: "Intake" },
  { name: "Intake Notes", type: "long", group: "intake", section: "Intake", internal: true },
];
// Filled in automatically, never typed: ID, Submitted By (who submitted it; never changes), Date Entered,
// Last Updated. The Principal Investigator is set on submit (the submitter's name to start) and is just a field.
export const MONEY_FIELDS = FIELDS.filter((f) => f.type === "money").map((f) => f.name);
export const URL_FIELDS = FIELDS.filter((f) => f.type === "url").map((f) => f.name);

// --- A work item's page: the Overview's quick-info boxes ------------------------
// The boxes at the top of every work item's Overview, in order. Any field name from FIELDS works, plus these computed
// ones: "Maturity" (TRL or CML, whichever the work type uses), "Strategic Score", "Priority" (OSDI / SFA),
// "Principal Investigator", "Date Entered" (shown as Submitted) and "Last Updated".
// While a work item waits for intake, the working values show what the proposer requested instead.
// Proposers never see the computed review boxes (Strategic Score, Priority) or OSDI's internal fields.
// To change what the boxes show, edit this list; nothing else needs to change.
export const QUICK_INFO = ["Status", "SFA", "Work Type", "Working Budget", "Budget Source", "Planned Start", "Planned Delivery",
  "Sponsor Area / Target", "AO or Directed", "Push/Pull", "Maturity", "Strategic Score", "Priority", "Principal Investigator",
  "Date Entered", "Last Updated"];

// --- Columns shown in the tables (click a header to sort) ---------------------
// "Strategic Score" is worked out from the scorecard; "Maturity" shows TRL or CML, whichever the work type uses.
// The Proposal Tracker's column picker can add any field; these are its defaults.
export const TRACKER_COLUMNS = ["ID", "Title", "SFA", "Work Type", "Stage", "Next step", "Principal Investigator", "Budget Source",
  "Working Budget", "Maturity", "Strategic Score", "Push/Pull", "OSDI Priority", "Planned Delivery", "Last Gate Decision"];
// Portfolio's table. It shows active work only, so it leaves out the closed-only columns; they
// stay in the list so the saved column orders written while Portfolio had closed segments keep their meaning.
export const PORTFOLIO_COLUMNS = ["ID", "Title", "SFA", "Work Type", "Stage", "SFA Priority", "Next step", "Status", "Archive Reason",
  "Principal Investigator", "Budget Source", "Working Budget", "Maturity", "Strategic Score", "Push/Pull", "OSDI Priority",
  "Planned Delivery", "Last Gate Decision", "Last Updated"];
export const CLOSED_ONLY_COLUMNS = ["Status", "Archive Reason"];
export const COMPUTED_COLUMNS = ["Next step", "Days in stage", "Maturity", "Strategic Score", "Principal Investigator",
  "Submitted By", "Date Entered", "Last Updated"];
export const COLUMN_LABELS: Record<string, string> = { "Principal Investigator": "PI", "Next step": "Next Step", "Days in stage": "Days in Stage" };
export const INTAKE_COLUMNS = ["ID", "Title", "Principal Investigator", "Suggested SFA", "Work Type",
  "Sponsor Area / Target", "Requested Budget", "Date Entered"];
export const ARCHIVE_COLUMNS = ["ID", "Title", "SFA", "Status", "Archive Reason", "Work Type", "Principal Investigator", "Last Updated"];
export const MY_COLUMNS = ["ID", "Title", "Work Type", "Status", "Stage", "SFA", "Requested Budget", "Working Budget", "Last Updated"];

// --- People and who sees what -------------------------------------------------
// sees:  "all" | "own" | { SFA: [...], "Work Type"?: [...] } (both must match)
// edits: "evaluation" = OSDI's fields on the proposals in their scope
//        "proposal"   = the proposal fields on their own proposals
// For SFA managers the SFA list is the SFAs they manage: their Dashboard and Tasks, and the work items they can edit.
// They can still view every SFA's proposals on the Tracker and Archive by switching on "All SFAs" themselves.
// The SFA lists below are the starting point; the Permissions page can change them.
export type SeesRule = "all" | "own" | { SFA: string[]; "Work Type"?: string[] };
export interface Person { title: string; sees: SeesRule; edits: "evaluation" | "proposal" }
export const PEOPLE: Record<string, Person> = {
  "Dr. Joe Hill Kittle": { title: "OSDI Director", sees: "all", edits: "evaluation" },
  "Dave Richardson": { title: "HITS SFA Manager", sees: { SFA: ["HITS"] }, edits: "evaluation" },
  "Ian Adams": { title: "TRaHP SFA Manager", sees: { SFA: ["TRaHP"] }, edits: "evaluation" },
  "Georgia DeNolfo": { title: "ASSET SFA Manager", sees: { SFA: ["ASSET"] }, edits: "evaluation" },
  "Dr. Bhanu Sood": { title: "Chief Technologist", sees: { SFA: SFAS, "Work Type": TECHNOLOGY_WORK }, edits: "evaluation" },
  "Michael Amato": { title: "Chief Architect", sees: { SFA: SFAS, "Work Type": MISSION_WORK }, edits: "evaluation" },
  "QUEST Team": { title: "Proposer", sees: "own", edits: "proposal" },
};
export const DEFAULT_PERSON = "Dr. Joe Hill Kittle";
export const CORE_TEAM = ["Dr. Joe Hill Kittle", "Dr. Bhanu Sood", "Michael Amato"]; // review Intake; set OSDI Priority
export const PERMISSION_ADMINS = ["Dr. Joe Hill Kittle"]; // see the Permissions and Lists pages

// Proposers see OSDI's Status, Stage and decisions on their own proposals (read-only).
export const PROPOSERS_SEE_EVALUATION = true;

// --- Pages --------------------------------------------------------------------
export const EVALUATOR_PAGES = ["My queue", "Dashboard", "Proposal Tracker", "Archive"];
export const CORE_PAGES = ["My queue", "Dashboard", "Intake", "Proposal Tracker", "Archive", "Workflow"];
export const ADMIN_PAGES = [...CORE_PAGES.filter((p) => p !== "Workflow"), "Permissions", "Lists", "Workflow"];
export const PROPOSER_PAGES = ["My Proposals"];
// Internal page names ("My queue" = Tasks, "Proposal Tracker" = Work Tracker, "Permissions" = People & Access).
// Each page's address and its name in the menu are in routes.ts;
// these lists decide who may open which.

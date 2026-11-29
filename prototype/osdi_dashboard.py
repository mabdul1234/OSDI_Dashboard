# OSDI PROPOSAL DASHBOARD - single-file tool
# ==========================================
#
# The proposal dashboard for NASA Goddard OSDI, written entirely in Python.
# It runs on your own computer, in your web browser. Every proposal in it is
# invented sample data.
#
# HOW TO RUN IT
#   PyCharm:   open this file and press the green Run button.
#   Terminal:  python osdi_dashboard.py
# The first run installs Streamlit (the web-app library) if it is missing,
# then opens the dashboard in your browser. Press the red Stop button in
# PyCharm (or Ctrl+C in a terminal) to stop it.
#
# WHAT IS IN THIS FILE (search for the section number to jump there)
#   SECTION 0   Setup: installs Streamlit if needed, then imports
#   SECTION 1   Settings: SFAs, statuses, stages, colors, fields, people, access
#   SECTION 2   Sample data: the 50 invented proposals
#   SECTION 3   Data store: where proposals and access rules live while the app runs
#   SECTION 4   Permission rules: who can see and edit which proposals
#   SECTION 5   Actions: submit a proposal, save changes, check required fields
#   SECTION 6   Screen helpers: formatting, bubbles, input boxes, tables, filters
#   SECTION 6b  Look and feel: colors, fonts, the blue top bar
#   SECTION 7   Pages: Dashboard, Proposal Tracker, Archive, Permissions, My Proposals
#   SECTION 8   Main app: the top bar, the left menu, and which page to show
#   SECTION 9   Launcher: makes PyCharm's Run button start the web app
#
# Most changes only touch SECTION 1.


# =============================================================================
# SECTION 0: SETUP
# Installs Streamlit the first time, so the file runs with no other steps.
# Streamlit also brings pandas (tables) and altair (charts) with it.
# =============================================================================
from __future__ import annotations

import html
import importlib.metadata
import math
import os
import random
import socket
import subprocess
import sys
import threading
import webbrowser
from datetime import date, timedelta

MIN_STREAMLIT = (1, 66)        # the bubbles and filters need at least this version
TESTED_STREAMLIT = "1.66.1"    # the version this file was tested with; installed if yours is older


def _ensure_streamlit() -> None:
    if sys.platform == "emscripten":  # running in the browser (stlite), which brings its own Streamlit
        return
    try:
        installed = importlib.metadata.version("streamlit")
        major_minor = tuple(int(part) for part in installed.split(".")[:2])
        if major_minor >= MIN_STREAMLIT:
            return
    except (importlib.metadata.PackageNotFoundError, ValueError):
        pass
    print("Installing Streamlit (one time, about a minute)...")
    subprocess.check_call([sys.executable, "-m", "pip", "install", f"streamlit=={TESTED_STREAMLIT}"])


_ensure_streamlit()

import altair as alt  # noqa: E402  (imported after the install check on purpose)
import pandas as pd  # noqa: E402
import streamlit as st  # noqa: E402


# =============================================================================
# SECTION 1: SETTINGS - edit this section to change the tool
# =============================================================================

APP_TITLE = "OSDI Proposal Dashboard"

# --- 1a. Strategic Focus Areas (portfolios) --------------------------------
SFAS = ["HITS", "TRaHP", "ASSET"]
UNASSIGNED = "Unassigned"                 # new proposals wait here until OSDI routes them
SFA_OPTIONS = SFAS + [UNASSIGNED]         # every value the SFA field can hold
NOT_SURE = "Not sure - let OSDI route it"  # what a proposer picks if they don't know the SFA

# --- 1b. Status: Future Potential and Rejected send a proposal to the Archive
STATUSES = ["Active", "Future Potential", "Rejected"]
ARCHIVED_STATUSES = ["Future Potential", "Rejected"]

# --- 1c. Workflow stages (the reference mission-concept path) ---------------
STAGES = [
    "1 - Idea at Core Team",
    "2 - SFA work-up",
    "3 - Science suitability",
    "4 - Entrance Gate (SPA)",
    "5 - Work defined (PIPR)",
    "6 - Readiness review (TMR)",
    "7 - Commitment Gate (PFR)",
    "8 - Blue/Red team",
    "9 - Submit or present",
    "10 - Outcome",
]

# --- 1d. Categories (dropdown options) --------------------------------------
WORK_TYPES = ["Mission concept", "Technology development", "Study",
              "IRAD investment", "Partnership / reimbursable"]
TECHNOLOGY_WORK = ["Technology development", "IRAD investment"]  # Chief Technologist's view
MISSION_WORK = ["Mission concept"]                               # Chief Architect's view
FUNDING_SOURCES = ["SFA discretionary", "Center IRAD", "External sponsor",
                   "Directorate", "To be determined"]
AUTHORIZATION_PATHS = ["Not yet determined", "SFA-only", "Sanction required", "IRAD portfolio"]
GATE_DECISIONS = ["None yet", "Approved", "Approved with conditions", "Rejected"]

# --- 1e. Colors -------------------------------------------------------------
# Each tone has three shades: "solid" for charts, "tint" for bubble fills,
# "ink" for the text on a bubble. The SFAs and the statuses each get a tone.
TONES = {
    "blue":  {"solid": "#0078d4", "tint": "#deecf9", "ink": "#004e8c"},
    "green": {"solid": "#5fb83a", "tint": "#dff6dd", "ink": "#0b6a0b"},
    "red":   {"solid": "#c4262e", "tint": "#fde7e9", "ink": "#a4262c"},
    "grey":  {"solid": "#8a8886", "tint": "#f3f2f1", "ink": "#605e5c"},
}
SFA_TONES = {"HITS": "blue", "TRaHP": "green", "ASSET": "red", UNASSIGNED: "grey"}
STATUS_TONES = {"Active": "blue", "Future Potential": "green", "Rejected": "red"}

# --- 1f. Fields: every attribute that describes a proposal ------------------
# group "proposal"   = filled in by the proposer (they can edit it any time)
# group "evaluation" = filled in by OSDI (only evaluators can edit it)
# type: text, long (multi-line), choice (dropdown), money, number, date
# Add a line here and the field appears on every form and detail view.
FIELDS = [
    {"name": "Title",              "type": "text",   "group": "proposal", "required": True},
    {"name": "Summary",            "type": "long",   "group": "proposal", "required": True},
    {"name": "Work Type",          "type": "choice", "group": "proposal", "required": True, "options": WORK_TYPES},
    {"name": "Estimated Budget",   "type": "money",  "group": "proposal"},
    {"name": "Requested Start",    "type": "date",   "group": "proposal"},
    {"name": "Duration (months)",  "type": "number", "group": "proposal"},
    {"name": "Funding Source",     "type": "choice", "group": "proposal", "options": FUNDING_SOURCES},
    {"name": "Partners",           "type": "text",   "group": "proposal"},
    {"name": "SFA",                "type": "choice", "group": "evaluation", "required": True, "options": SFA_OPTIONS},
    {"name": "Status",             "type": "choice", "group": "evaluation", "required": True, "options": STATUSES},
    {"name": "Stage",              "type": "choice", "group": "evaluation", "required": True, "options": STAGES},
    {"name": "Authorization Path", "type": "choice", "group": "evaluation", "options": AUTHORIZATION_PATHS},
    {"name": "Last Gate Decision", "type": "choice", "group": "evaluation", "options": GATE_DECISIONS},
    {"name": "Conditions",         "type": "long",   "group": "evaluation"},
    {"name": "Archive Reason",     "type": "text",   "group": "evaluation"},
    {"name": "Evaluator Notes",    "type": "long",   "group": "evaluation"},
]
# Filled in automatically, never typed: ID, Principal Investigator, Date Entered, Last Updated

# --- 1g. Columns shown in the tables (click a header to sort) ---------------
TRACKER_COLUMNS = ["ID", "Title", "SFA", "Work Type", "Stage", "Principal Investigator",
                   "Date Entered", "Estimated Budget", "Last Gate Decision"]
ARCHIVE_COLUMNS = ["ID", "Title", "SFA", "Status", "Archive Reason", "Work Type",
                   "Principal Investigator", "Last Updated"]
MY_COLUMNS = ["ID", "Title", "Work Type", "SFA", "Status", "Stage", "Estimated Budget", "Last Updated"]

# --- 1h. People and who sees what -------------------------------------------
# sees:  "all"                      every proposal
#        "own"                      only proposals where they are the Principal Investigator
#        {"SFA": [...]}             proposals whose SFA is in the list
#        {"SFA": [...], "Work Type": [...]}   both must match
# edits: "evaluation" = OSDI's fields on what they can see
#        "proposal"   = the proposal fields on their own proposals
# The SFA lists below are the starting point; the Permissions page can change them.
PEOPLE = {
    "Dr. Joe Hill Kittle": {"title": "OSDI Director",      "sees": "all",                    "edits": "evaluation"},
    "Dave Richardson":     {"title": "HITS SFA Manager",   "sees": {"SFA": ["HITS"]},        "edits": "evaluation"},
    "Ian Adams":           {"title": "TRaHP SFA Manager",  "sees": {"SFA": ["TRaHP"]},       "edits": "evaluation"},
    "Georgia DeNofo":      {"title": "ASSET SFA Manager",  "sees": {"SFA": ["ASSET"]},       "edits": "evaluation"},
    "Dr. Bhanu Sood":      {"title": "Chief Technologist",
                            "sees": {"SFA": SFA_OPTIONS, "Work Type": TECHNOLOGY_WORK}, "edits": "evaluation"},
    "Michael Amato":       {"title": "Chief Architect",
                            "sees": {"SFA": SFA_OPTIONS, "Work Type": MISSION_WORK},    "edits": "evaluation"},
    "QUEST Team":          {"title": "Proposer",           "sees": "own",                    "edits": "proposal"},
}
DEFAULT_PERSON = "Dr. Joe Hill Kittle"
PERMISSION_ADMINS = ["Dr. Joe Hill Kittle"]  # only these people see the Permissions page

# Proposers see OSDI's Status, Stage and decisions on their own proposals (read-only).
PROPOSERS_SEE_EVALUATION = True


# =============================================================================
# SECTION 2: SAMPLE DATA - 50 invented proposals
# Each line: (title, SFA, work type, principal investigator, status).
# Everything else (stage, dates, budget, ...) is filled in by build_sample_data()
# with a fixed random seed, so the demo looks the same every time.
# =============================================================================
QUEST = "QUEST Team"
SAMPLE_PROPOSALS = [
    ("Compact X-ray mirror maturation",              "TRaHP", "Technology development",     "Dr. Priya Shah",   "Active"),
    ("SmallSat heliophysics constellation study",    "HITS",  "Study",                      "Dr. Marcus Lee",   "Active"),
    ("Lunar surface laser comm terminal",            "ASSET", "Mission concept",            "Dr. Hannah Cole",  "Active"),
    ("Earth science lidar CubeSat pathfinder",       "HITS",  "Mission concept",            "Dr. Tom Alvarez",  "Active"),
    ("Autonomous rendezvous sensor suite",           "ASSET", "Technology development",     "Dr. June Kim",     "Active"),
    ("In-space servicing tool changer",              "ASSET", "Technology development",     "Dr. Priya Shah",   "Active"),
    ("Quantum gravimetry pathfinder",                "TRaHP", "Mission concept",            "Dr. Marcus Lee",   "Future Potential"),
    ("Cryocooler for infrared detectors",            "TRaHP", "IRAD investment",            "Dr. Hannah Cole",  "Active"),
    ("Exoplanet coronagraph wavefront control",      "HITS",  "Technology development",     "Dr. Tom Alvarez",  "Active"),
    ("Space weather nowcasting data partnership",    "HITS",  "Partnership / reimbursable", "Dr. June Kim",     "Rejected"),
    ("Additively manufactured optical bench",        "TRaHP", "Technology development",     "Dr. Omar Haddad",  "Rejected"),
    ("UV transient survey SmallSat concept",         "HITS",  "Mission concept",            "Dr. Lena Fischer", "Active"),
    ("AI-assisted anomaly detection for ground ops", UNASSIGNED, "Study",                   QUEST,              "Active"),
    ("Deep space optical comm ground terminal",      "ASSET", "Partnership / reimbursable", "Dr. Ravi Patel",   "Future Potential"),
    ("Radiation-hardened edge computing module",     "ASSET", "IRAD investment",            "Dr. Sofia Marin",  "Active"),
    ("Solar sail attitude control demonstration",    "HITS",  "Technology development",     "Dr. Kwame Mensah", "Active"),
    ("Ocean color hyperspectral imager",             "HITS",  "Mission concept",            "Dr. Priya Shah",   "Active"),
    ("Lunar regolith thermal mapping study",         "ASSET", "Study",                      "Dr. Marcus Lee",   "Active"),
    ("Starshade formation flying analysis",          "TRaHP", "Study",                      "Dr. Hannah Cole",  "Future Potential"),
    ("Microwave kinetic inductance detector array",  "TRaHP", "Technology development",     "Dr. Tom Alvarez",  "Active"),
    ("Mars aerial scout concept",                    "ASSET", "Mission concept",            "Dr. June Kim",     "Active"),
    ("Precision formation flying testbed",           "HITS",  "IRAD investment",            "Dr. Omar Haddad",  "Active"),
    ("Ice-penetrating radar for ocean world analogs", "TRaHP", "Mission concept",           "Dr. Lena Fischer", "Future Potential"),
    ("Cislunar navigation beacon network",           "ASSET", "Mission concept",            "Dr. Ravi Patel",   "Active"),
    ("Low-cost star tracker partnership",            "HITS",  "Partnership / reimbursable", "Dr. Sofia Marin",  "Active"),
    ("Thermal coating degradation study",            "TRaHP", "Study",                      QUEST,              "Future Potential"),
    ("Gravitational wave detector laser stability",  "TRaHP", "Technology development",     "Dr. Kwame Mensah", "Active"),
    ("Green monopropellant SmallSat thruster",       "ASSET", "IRAD investment",            "Dr. Priya Shah",   "Active"),
    ("Magnetospheric multiscale follow-on study",    "HITS",  "Study",                      "Dr. Marcus Lee",   "Rejected"),
    ("Wildfire detection thermal constellation",     "HITS",  "Mission concept",            "Dr. Hannah Cole",  "Active"),
    ("Lunar dust mitigation coatings",               "ASSET", "Technology development",     QUEST,              "Active"),
    ("X-ray polarimetry pathfinder",                 "TRaHP", "Mission concept",            "Dr. Tom Alvarez",  "Active"),
    ("University ground station partnership",        UNASSIGNED, "Partnership / reimbursable", "Dr. June Kim",  "Active"),
    ("Neutron star timing instrument concept",       "TRaHP", "Mission concept",            "Dr. Omar Haddad",  "Active"),
    ("Autonomous science planning software",         UNASSIGNED, "IRAD investment",         "Dr. Lena Fischer", "Active"),
    ("Ionospheric scintillation CubeSat",            "HITS",  "Mission concept",            "Dr. Ravi Patel",   "Active"),
    ("Robotic arm force-feedback controller",        "ASSET", "Technology development",     "Dr. Sofia Marin",  "Active"),
    ("Cosmic dust collector reentry study",          "TRaHP", "Study",                      "Dr. Kwame Mensah", "Rejected"),
    ("Asteroid sample handling glovebox",            "ASSET", "Technology development",     "Dr. Priya Shah",   "Active"),
    ("Solar wind ion spectrometer upgrade",          "HITS",  "IRAD investment",            "Dr. Marcus Lee",   "Active"),
    ("Infrared spectrometer miniaturization",        "TRaHP", "IRAD investment",            "Dr. Hannah Cole",  "Active"),
    ("Venus atmospheric probe concept",              "ASSET", "Mission concept",            "Dr. Tom Alvarez",  "Future Potential"),
    ("Commercial rideshare integration study",       UNASSIGNED, "Study",                   "Dr. June Kim",     "Rejected"),
    ("Coronal mass ejection imager",                 "HITS",  "Mission concept",            "Dr. Omar Haddad",  "Active"),
    ("Large deployable antenna hinge",               "ASSET", "Technology development",     "Dr. Lena Fischer", "Active"),
    ("Dark energy survey data partnership",          "TRaHP", "Partnership / reimbursable", "Dr. Ravi Patel",   "Active"),
    ("Climate-grade radiometer calibration",         "HITS",  "Technology development",     QUEST,              "Active"),
    ("Lunar habitat power beaming study",            "ASSET", "Study",                      "Dr. Sofia Marin",  "Future Potential"),
    ("Exoplanet transit SmallSat concept",           "TRaHP", "Mission concept",            "Dr. Kwame Mensah", "Active"),
    ("Machine learning for proposal triage",         UNASSIGNED, "Study",                   QUEST,              "Active"),
]

SUMMARIES = {
    "Mission concept": "Define the mission, payload, and cost for {t}, ready for an Entrance Gate decision.",
    "Technology development": "Mature the technology behind {t} to the next readiness level, with a test plan.",
    "Study": "A focused study of {t} that answers a sponsor's question and ends in a report.",
    "IRAD investment": "Internal R&D funding for {t}, ranked within the yearly IRAD portfolio.",
    "Partnership / reimbursable": "A partnership for {t}, with the partner covering some or all of the cost.",
}
BUDGET_RANGES = {  # dollars, low to high
    "Mission concept": (400_000, 4_500_000),
    "Technology development": (150_000, 1_500_000),
    "Study": (50_000, 300_000),
    "IRAD investment": (80_000, 400_000),
    "Partnership / reimbursable": (100_000, 1_500_000),
}
FUTURE_POTENTIAL_REASONS = ["Strong case; waiting on technology maturity",
                            "Revisit after the next budget cycle",
                            "Good fit, but no sponsor yet"]
REJECTED_REASONS = ["Outside current SFA strategy",
                    "Duplicates existing agency work",
                    "Cost too high for the expected return"]


def build_sample_data() -> list[dict]:
    rng = random.Random(2026)
    first_day, last_day = date(2025, 11, 3), date(2026, 10, 23)
    proposals = []
    for number, (title, sfa, work_type, pi, status) in enumerate(SAMPLE_PROPOSALS, start=1):
        entered = first_day + timedelta(days=rng.randint(0, (last_day - first_day).days))
        updated = entered + timedelta(days=rng.randint(0, (last_day - entered).days))
        if sfa == UNASSIGNED:
            stage = 0
        elif status in ARCHIVED_STATUSES:
            stage = rng.randint(0, 3)
        else:
            stage = rng.choices(range(10), weights=[2, 6, 2, 4, 4, 3, 3, 2, 2, 1])[0]
        if status == "Rejected":
            gate = "Rejected"
        elif stage >= 4:
            gate = rng.choice(["Approved", "Approved", "Approved with conditions"])
        elif stage == 3:
            gate = rng.choice(["None yet", "Approved"])
        else:
            gate = "None yet"
        if work_type == "IRAD investment":
            path = "IRAD portfolio"
        elif sfa == UNASSIGNED:
            path = "Not yet determined"
        elif stage >= 3:
            path = "Sanction required"
        else:
            path = rng.choice(["Not yet determined", "SFA-only"])
        low, high = BUDGET_RANGES[work_type]
        reason = ""
        if status == "Future Potential":
            reason = rng.choice(FUTURE_POTENTIAL_REASONS)
        elif status == "Rejected":
            reason = rng.choice(REJECTED_REASONS)
        proposals.append({
            "ID": number,
            "Title": title,
            "Summary": SUMMARIES[work_type].format(t=title.lower()),
            "Work Type": work_type,
            "Estimated Budget": round(rng.randint(low, high), -4),
            "Requested Start": (entered + timedelta(days=rng.randint(60, 240))).isoformat(),
            "Duration (months)": rng.choice([6, 9, 12, 18, 24, 36]),
            "Funding Source": {"IRAD investment": "Center IRAD",
                               "Partnership / reimbursable": "External sponsor"}.get(
                                   work_type, rng.choice(FUNDING_SOURCES)),
            "Partners": rng.choice(["", "", "University partner", "Industry partner", "Another NASA center"]),
            "SFA": sfa,
            "Status": status,
            "Stage": STAGES[stage],
            "Authorization Path": path,
            "Last Gate Decision": gate,
            "Conditions": ("Deliver the updated cost estimate before the next gate review."
                           if gate == "Approved with conditions" else ""),
            "Archive Reason": reason,
            "Evaluator Notes": "",
            "Principal Investigator": pi,
            "Date Entered": entered.isoformat(),
            "Last Updated": updated.isoformat(),
        })
    return proposals


# =============================================================================
# SECTION 3: DATA STORE
# One shared store, kept in memory while the app runs. Every browser tab sees
# the same data, so a proposal submitted as the QUEST Team shows up when you
# switch to Dave Richardson. It holds:
#   proposals  the list of proposals
#   access     each person's SFA list (the Permissions page edits these)
# Stopping the app (or pressing "Reset demo data") goes back to the 50 sample
# proposals and the access rules in SECTION 1.
# =============================================================================

@st.cache_resource
def get_store() -> dict:
    proposals = build_sample_data()
    access = {name: list(info["sees"]["SFA"]) for name, info in PEOPLE.items()
              if isinstance(info["sees"], dict) and "SFA" in info["sees"]}
    return {"proposals": proposals, "next_id": len(proposals) + 1, "access": access}


def all_proposals() -> list[dict]:
    return get_store()["proposals"]


def get_proposal(proposal_id: int) -> dict:
    return next(p for p in all_proposals() if p["ID"] == proposal_id)


def reset_store() -> None:
    get_store.clear()


# =============================================================================
# SECTION 4: PERMISSION RULES
# Every page asks visible_proposals() for its rows, so nobody can reach a
# proposal their rule doesn't allow.
# =============================================================================

def can_see(person: str, proposal: dict) -> bool:
    rule = PEOPLE[person]["sees"]
    if rule == "all":
        return True
    if rule == "own":
        return proposal["Principal Investigator"] == person
    for field, allowed in rule.items():
        if field == "SFA":
            allowed = get_store()["access"][person]  # the live list, as edited on the Permissions page
        if proposal.get(field) not in allowed:
            return False
    return True


def visible_proposals(person: str) -> list[dict]:
    return [p for p in all_proposals() if can_see(person, p)]


def is_evaluator(person: str) -> bool:
    return PEOPLE[person]["edits"] == "evaluation"


def editable_group(person: str, proposal: dict) -> str | None:
    """Which group of fields this person may edit on this proposal, if any."""
    if not can_see(person, proposal):
        return None
    if PEOPLE[person]["edits"] == "proposal" and proposal["Principal Investigator"] != person:
        return None
    return PEOPLE[person]["edits"]


# =============================================================================
# SECTION 5: ACTIONS
# The only functions that change data. Each checks permissions and required
# fields first, then saves.
# =============================================================================

class FormError(Exception):
    pass


def field_def(name: str) -> dict:
    return next(f for f in FIELDS if f["name"] == name)


def fields_in(group: str) -> list[dict]:
    return [f for f in FIELDS if f["group"] == group]


def clean_value(field: dict, value):
    """Turn what a form returns into what we store."""
    if value is None:
        return None
    if field["type"] == "date":
        return value.isoformat() if isinstance(value, date) else (str(value)[:10] or None)
    if field["type"] in ("money", "number"):
        return int(value) if float(value).is_integer() else float(value)
    value = str(value).strip()
    return value or None


def check_required(record: dict) -> None:
    missing = [f["name"] for f in FIELDS if f.get("required") and not record.get(f["name"])]
    if record.get("Status") in ARCHIVED_STATUSES and not record.get("Archive Reason"):
        missing.append("Archive Reason (needed for Future Potential or Rejected)")
    if missing:
        raise FormError("Please fill in: " + ", ".join(missing))


def submit_proposal(person: str, values: dict, sfa_choice: str) -> dict:
    store = get_store()
    record = {f["name"]: None for f in FIELDS}
    record.update({name: clean_value(field_def(name), v) for name, v in values.items()})
    today = date.today().isoformat()
    record.update({
        "ID": store["next_id"],
        "SFA": sfa_choice if sfa_choice in SFAS else UNASSIGNED,
        "Status": "Active",
        "Stage": STAGES[0],
        "Authorization Path": AUTHORIZATION_PATHS[0],
        "Last Gate Decision": GATE_DECISIONS[0],
        "Principal Investigator": person,
        "Date Entered": today,
        "Last Updated": today,
    })
    check_required(record)
    store["proposals"].append(record)
    store["next_id"] += 1
    return record


def save_changes(person: str, proposal_id: int, values: dict) -> list[str]:
    """Save edits to one group of fields. Returns the names of fields that changed."""
    proposal = get_proposal(proposal_id)
    group = editable_group(person, proposal)
    if group is None:
        raise FormError("You can't edit this proposal.")
    allowed = {f["name"] for f in fields_in(group)}
    cleaned = {name: clean_value(field_def(name), v) for name, v in values.items() if name in allowed}
    check_required({**proposal, **cleaned})
    changed = [name for name, v in cleaned.items() if proposal.get(name) != v]
    if changed:
        proposal.update(cleaned)
        proposal["Last Updated"] = date.today().isoformat()
    return changed


def set_sfa_access(person: str, widget_key: str) -> None:
    """Permissions page: save the SFA bubbles picked for one person."""
    get_store()["access"][person] = list(st.session_state[widget_key])


# =============================================================================
# SECTION 6: SCREEN HELPERS
# Small building blocks the pages share: formatting values, colored bubbles,
# input boxes, tables, and the filter bar.
# =============================================================================

def to_date(value):
    return date.fromisoformat(str(value)[:10]) if value else None


def show_value(field_name: str, value) -> str:
    """How one stored value reads on screen."""
    if value in (None, ""):
        return "—"
    kind = field_def(field_name)["type"] if any(f["name"] == field_name for f in FIELDS) else "text"
    if kind == "money":
        return f"${value:,.0f}"
    if kind == "date" or field_name in ("Date Entered", "Last Updated"):
        d = to_date(value)
        return f"{d:%b} {d.day}, {d.year}"
    return str(value)


def slug(text: str) -> str:
    """Make text safe to use inside a widget key, e.g. 'Future Potential' -> 'Future-Potential'."""
    return "".join(ch if ch.isalnum() else "-" for ch in text)


def tone_of(field_name: str, value) -> dict:
    """The color tone for a value: SFAs and statuses have their own, everything else is grey."""
    if field_name == "SFA":
        return TONES[SFA_TONES.get(value, "grey")]
    if field_name == "Status":
        return TONES[STATUS_TONES.get(value, "grey")]
    return TONES["grey"]


def bubble(field_name: str, value) -> str:
    """HTML for one rounded, colored bubble."""
    tone = tone_of(field_name, value)
    return (f'<span class="bubble" style="background:{tone["tint"]};color:{tone["ink"]};'
            f'border-color:{tone["solid"]}">{html.escape(str(value))}</span>')


def field_html(label: str, value) -> str:
    """Label over value for the read-only detail view. SFA, Status and Work Type show as bubbles."""
    if label in ("SFA", "Status", "Work Type") and value:
        text_html = bubble(label, value)
    else:
        text_html = html.escape(show_value(label, value))
    return f'<div class="f-label">{html.escape(label)}</div><div class="f-value">{text_html}</div>'


def input_box(field: dict, value, key: str, locked: bool = False):
    """One input widget, chosen by the field's type."""
    label = field["name"] + (" *" if field.get("required") and not locked else "")
    kind = field["type"]
    if kind == "long":
        return st.text_area(label, value or "", key=key, disabled=locked, height=100)
    if kind == "choice":
        options = list(field["options"])
        if value and value not in options:
            options.append(value)
        index = options.index(value) if value in options else None
        return st.selectbox(label, options, index=index, key=key, disabled=locked, placeholder="Choose")
    if kind in ("money", "number"):
        return st.number_input(label, value=float(value) if value not in (None, "") else None,
                               min_value=0.0, step=10000.0 if kind == "money" else 1.0, format="%.0f",
                               key=key, disabled=locked)
    if kind == "date":
        return st.date_input(label, value=to_date(value), key=key, disabled=locked, format="YYYY-MM-DD")
    return st.text_input(label, value or "", key=key, disabled=locked)


def form_inputs(group: str, record: dict | None, key: str, locked: bool = False) -> dict:
    """Input boxes for every field in a group: short ones two per row, long ones full width."""
    values = {}
    group_fields = fields_in(group)
    short = [f for f in group_fields if f["type"] != "long"]
    columns = st.columns(2)
    for i, field in enumerate(short):
        with columns[i % 2]:
            values[field["name"]] = input_box(field, (record or {}).get(field["name"]),
                                              f"{key}-{field['name']}", locked)
    for field in group_fields:
        if field["type"] == "long":
            values[field["name"]] = input_box(field, (record or {}).get(field["name"]),
                                              f"{key}-{field['name']}", locked)
    return values


def show_fields(group: str, record: dict) -> None:
    """Read-only view of a group of fields."""
    group_fields = fields_in(group)
    columns = st.columns(2)
    short = [f for f in group_fields if f["type"] != "long"]
    for i, field in enumerate(short):
        columns[i % 2].markdown(field_html(field["name"], record.get(field["name"])), unsafe_allow_html=True)
    for field in group_fields:
        if field["type"] == "long" and record.get(field["name"]):
            st.markdown(field_html(field["name"], record[field["name"]]), unsafe_allow_html=True)


# Table columns drawn as bubbles, with the options and colors for each.
BUBBLE_COLUMNS = {
    "SFA":       (SFA_OPTIONS, [TONES[SFA_TONES[s]]["tint"] for s in SFA_OPTIONS]),
    "Status":    (STATUSES,    [TONES[STATUS_TONES[s]]["tint"] for s in STATUSES]),
    "Work Type": (WORK_TYPES,  [TONES["grey"]["tint"]] * len(WORK_TYPES)),
}


def table_cell(name: str, value):
    """Turn one stored value into what the table shows."""
    if name in BUBBLE_COLUMNS:
        return [value] if value else []  # bubble columns take a list of values
    if name in ("Date Entered", "Last Updated") or (
            any(f["name"] == name for f in FIELDS) and field_def(name)["type"] == "date"):
        return to_date(value)
    return value


def pick_from_table(rows: list[dict], columns: list[str], key: str) -> int | None:
    """Sortable table with clickable rows. Returns the ID of the clicked row."""
    frame = pd.DataFrame([{c: table_cell(c, r.get(c)) for c in columns} for r in rows], columns=columns)
    config = {"ID": st.column_config.NumberColumn("ID", format="%d", width="small")}
    for name in columns:
        if name in BUBBLE_COLUMNS:
            options, colors = BUBBLE_COLUMNS[name]
            config[name] = st.column_config.MultiselectColumn(name, options=options, color=colors)
        elif name == "Estimated Budget":
            config[name] = st.column_config.NumberColumn(name, format="$%,.0f")
        elif name in ("Date Entered", "Last Updated", "Requested Start"):
            config[name] = st.column_config.DateColumn(name, format="MMM D, YYYY")
    ids = tuple(r["ID"] for r in rows)
    height = min(36 + 35 * len(rows), 600)  # show every row, up to about 16, then scroll
    event = st.dataframe(frame, hide_index=True, on_select="rerun", selection_mode="single-row",
                         column_config=config, key=f"{key}-{hash(ids)}", placeholder="—", height=height)
    picked = event.selection.rows if event is not None else []
    return int(frame.iloc[picked[0]]["ID"]) if picked else None


def matches_search(proposal: dict, text: str) -> bool:
    words = ["Title", "Summary", "Principal Investigator", "Partners", "Archive Reason", "Evaluator Notes"]
    haystack = " ".join(str(proposal.get(w) or "") for w in words).lower()
    return text.lower() in haystack


def remove_filter_value(widget_key: str, value) -> None:
    """Click on an active-filter bubble: drop that one value."""
    st.session_state[widget_key] = [v for v in st.session_state.get(widget_key, []) if v != value]


def clear_filters(widget_keys: list[str], search_key: str) -> None:
    """The Clear filters button: empty every filter on the page."""
    for widget_key in widget_keys:
        st.session_state[widget_key] = []
    st.session_state[search_key] = ""


def filter_bar(rows: list[dict], page_key: str, filters: list[tuple[str, list[str]]]) -> list[dict]:
    """Filter buttons above a table, each opening a set of bubbles to pick from.
    filters = [(field name, options), ...]. When any filter is on, a bar of the
    active filters appears, with a Clear filters button. Returns the matching rows."""
    keys = {field: f"{slug(field).lower()}-{page_key}" for field, _ in filters}
    search_key = f"search-{page_key}"

    with st.container(horizontal=True, vertical_alignment="bottom", key=f"filters-{page_key}"):
        for field, options in filters:
            with st.popover(field, icon=":material/filter_list:"):
                st.pills(field, options, selection_mode="multi", key=keys[field], label_visibility="collapsed")
        st.text_input("Search", placeholder="Search titles, people, summaries, notes",
                      key=search_key, label_visibility="collapsed", width=340)

    picked = {field: st.session_state.get(keys[field]) or [] for field, _ in filters}
    search = (st.session_state.get(search_key) or "").strip()

    if any(picked.values()) or search:
        with st.container(horizontal=True, vertical_alignment="center", key=f"active-{page_key}"):
            st.markdown('<span class="active-label">Active filters</span>', unsafe_allow_html=True)
            for field, values in picked.items():
                for value in values:
                    st.button(f"{field}: {value}", icon=":material/close:",
                              key=f"chip-{slug(value)}-{keys[field]}",
                              on_click=remove_filter_value, args=(keys[field], value))
            if search:
                st.button(f"Search: {search}", icon=":material/close:", key=f"chip-search-{page_key}",
                          on_click=lambda: st.session_state.update({search_key: ""}))
            st.button("Clear filters", type="tertiary", key=f"clear-{page_key}",
                      on_click=clear_filters, args=(list(keys.values()), search_key))

    for field, values in picked.items():
        if values:
            rows = [p for p in rows if p[field] in values]
    if search:
        rows = [p for p in rows if matches_search(p, search)]
    return rows


def flash(message: str) -> None:
    st.session_state["flash"] = message


# =============================================================================
# SECTION 6b: LOOK AND FEEL
# Styling only: the blue top bar, Segoe UI type, white inputs with thin grey
# borders, the left menu, the colored bubbles and the dashboard cards.
# Streamlit draws the page; this CSS (web styling rules) changes how it looks.
# =============================================================================
BLUE = TONES["blue"]["solid"]
TOP_BAR_HEIGHT = 56  # pixels


def bubble_group_css() -> str:
    """Colors for the pick-a-bubble filters. CSS can't read a bubble's text, so the
    colors go by position: bubble widgets whose key starts with "sfa-" list
    SFA_OPTIONS in order, and "status-" ones (the Archive's Status filter) list
    ARCHIVED_STATUSES in order."""
    rules = []
    for key_start, options, tones in (("sfa-", SFA_OPTIONS, SFA_TONES),
                                      ("status-", ARCHIVED_STATUSES, STATUS_TONES)):
        for position, option in enumerate(options, start=1):
            tone = TONES[tones[option]]
            pill = f'[class*="st-key-{key_start}"] button[data-variant="pills"]:nth-of-type({position})'
            rules.append(f'{pill}:hover {{ border-color: {tone["solid"]} !important; color: {tone["ink"]} !important; }}')
            rules.append(f'{pill}[aria-pressed="true"] {{ background: {tone["tint"]} !important; '
                         f'border-color: {tone["solid"]} !important; color: {tone["ink"]} !important; }}')
    # Active-filter bubbles: colored by the value they hold (keys start "chip-<value>-")
    for values, tones in ((SFA_OPTIONS, SFA_TONES), (STATUSES, STATUS_TONES)):
        for value in values:
            tone = TONES[tones[value]]
            rules.append(f'[class*="st-key-chip-{slug(value)}-"] button {{ background: {tone["tint"]} !important; '
                         f'border-color: {tone["solid"]} !important; color: {tone["ink"]} !important; }}')
    return "\n".join(rules)


CSS = f"""
<style>
:root {{ --blue: {BLUE}; --blue-dark: #005a9e; --ink: #323130; --ink2: #605e5c;
        --line: #edebe9; --wash: #faf9f8; --wash2: #f3f2f1; }}
html, body, .stApp, h1, h2, h3, h4, p, li, label, input, textarea, button, td, th,
[data-testid="stMarkdownContainer"], [data-testid="stCaptionContainer"] {{
  font-family: "Segoe UI", "Segoe UI Web (West European)", -apple-system, BlinkMacSystemFont,
               Roboto, "Helvetica Neue", Arial, sans-serif !important; }}
.stApp {{ background: #ffffff; color: var(--ink); }}

/* hide Streamlit's own header, menu and footer */
header[data-testid="stHeader"], [data-testid="stToolbar"], [data-testid="stDecoration"],
[data-testid="stStatusWidget"], #MainMenu, footer, [data-testid="stSidebarCollapseButton"],
[data-testid="stSidebarCollapsedControl"], [data-testid="stExpandSidebarButton"] {{ display: none !important; }}

/* the blue top bar, fixed across the top */
.top-bar {{ position: fixed; top: 0; left: 0; right: 0; height: {TOP_BAR_HEIGHT}px; z-index: 999990;
  background: var(--blue); color: #fff; display: flex; align-items: center; justify-content: flex-end;
  padding: 0 24px; }}
.top-title {{ font-size: 17px; font-weight: 600; letter-spacing: .01em; }}
/* the demo controls, placed on top of the bar's left corner */
.st-key-demo-bar {{ position: fixed; top: 0; left: 0; height: {TOP_BAR_HEIGHT}px; z-index: 999991;
  width: auto !important; padding: 0 16px; }}
.demo-label {{ color: #fff; font-size: 11px; font-weight: 600; letter-spacing: .06em;
  text-transform: uppercase; opacity: .9; white-space: nowrap; }}
.st-key-demo-bar [data-baseweb="select"] > div {{ border: none !important; border-radius: 4px !important;
  min-height: 36px; }}
.st-key-demo-bar button {{ background: transparent !important; color: #fff !important;
  border: 1px solid rgba(255,255,255,.7) !important; border-radius: 4px !important; min-height: 36px; }}
.st-key-demo-bar button:hover {{ background: rgba(255,255,255,.12) !important; }}

/* push the page below the bar */
[data-testid="stSidebar"] {{ top: {TOP_BAR_HEIGHT}px !important; height: calc(100vh - {TOP_BAR_HEIGHT}px) !important;
  background: var(--wash) !important; border-right: 1px solid var(--line); min-width: 230px !important;
  max-width: 230px !important; }}
[data-testid="stSidebar"] > div:first-child {{ background: var(--wash) !important; }}
[data-testid="stSidebarHeader"] {{ display: none !important; }}
[data-testid="stSidebarUserContent"] {{ padding-top: 16px !important; }}
[data-testid="stMain"] .block-container, [data-testid="stMainBlockContainer"] {{
  padding-top: {TOP_BAR_HEIGHT + 24}px !important; padding-left: 40px !important; padding-right: 40px !important;
  max-width: 100% !important; }}

/* left menu: the page radio drawn as menu links */
[data-testid="stSidebar"] [data-testid="stRadio"], [data-testid="stSidebar"] [data-testid="stRadio"] > div,
[data-testid="stSidebar"] [role="radiogroup"] {{ width: 100% !important; }}
[data-testid="stSidebar"] [role="radiogroup"] {{ gap: 2px !important; }}
[data-testid="stSidebar"] [role="radiogroup"] label {{ margin: 0 !important; padding: 10px 14px !important;
  width: 100%; border-left: 3px solid transparent; border-radius: 0 4px 4px 0; cursor: pointer; }}
[data-testid="stSidebar"] [role="radiogroup"] label > div:first-child {{ display: none !important; }}
[data-testid="stSidebar"] [role="radiogroup"] label > div > div:not([data-testid="stMarkdownContainer"]) {{ display: none !important; }}
[data-testid="stSidebar"] [role="radiogroup"] label:hover {{ background: var(--wash2); }}
[data-testid="stSidebar"] [role="radiogroup"] label:has(input:checked) {{ background: #e6f0fa;
  border-left-color: var(--blue); }}
[data-testid="stSidebar"] [role="radiogroup"] label:has(input:checked) p {{ font-weight: 600; color: var(--blue-dark); }}
[data-testid="stSidebar"] [role="radiogroup"] p {{ font-size: 14px !important; color: var(--ink); }}

/* type */
h1 {{ font-size: 26px !important; font-weight: 600 !important; color: var(--ink) !important; padding: 0 0 6px !important; }}
h2, h3 {{ font-size: 20px !important; font-weight: 600 !important; color: var(--ink) !important; }}
[data-testid="stHeadingWithActionElements"] a, h1 a, h2 a, h3 a {{ display: none !important; }}
[data-testid="stCaptionContainer"] {{ color: var(--ink2) !important; font-size: 13px !important; }}

/* inputs and buttons: white, 1px grey border, small corners */
[data-baseweb="input"], [data-baseweb="base-input"], [data-baseweb="textarea"], [data-baseweb="select"] > div {{
  background: #fff !important; border-radius: 4px !important; }}
[data-baseweb="input"], [data-baseweb="textarea"], [data-baseweb="select"] > div {{
  border: 1px solid #8a8886 !important; }}
[data-baseweb="input"] input, [data-baseweb="textarea"] textarea {{ background: #fff !important; }}
[data-testid="stTextInputRootElement"], [data-testid="stTextAreaRootElement"], [data-testid="stNumberInputContainer"],
[data-testid="stDateInputField"] {{ background: #fff !important; border-radius: 4px !important; }}
[data-testid="stNumberInput"] button {{ background: #fff !important; }}
.stButton button, .stFormSubmitButton button, [data-testid="stPopover"] button {{ border-radius: 4px !important;
  font-weight: 600 !important; }}
button[kind="primary"], button[kind="primaryFormSubmit"], [data-testid^="stBaseButton-primary"] {{
  background: var(--blue) !important; border-color: var(--blue) !important; color: #fff !important; }}
button[kind="primary"]:hover, button[kind="primaryFormSubmit"]:hover {{ background: var(--blue-dark) !important; }}
button[kind="secondary"], [data-testid="stBaseButton-secondary"] {{ border: 1px solid #8a8886 !important; }}

/* bubbles: rounded pills used for SFA, Status, Work Type and the filters */
.bubble {{ display: inline-block; padding: 2px 12px; border-radius: 999px; font-size: 13px; font-weight: 600;
  border: 1px solid; line-height: 1.5; margin: 0 6px 4px 0; white-space: nowrap; }}
button[data-variant="pills"] {{ border-radius: 999px !important; font-weight: 600 !important;
  background: #fff !important; border: 1px solid #d2d0ce !important; color: #a19f9d !important; }}
button[data-variant="pills"][aria-pressed="true"] {{ background: #e6f0fa !important; border-color: var(--blue) !important;
  color: var(--blue-dark) !important; }}
[class*="st-key-chip-"] button {{ border-radius: 999px !important; min-height: 30px !important; padding: 2px 12px !important;
  font-size: 13px !important; background: var(--wash2) !important; border: 1px solid #c8c6c4 !important; }}
[class*="st-key-active-"] {{ background: var(--wash); border: 1px solid var(--line); border-radius: 8px;
  padding: 8px 12px; margin-top: 4px; }}
.active-label {{ font-size: 12px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--ink2); }}
{bubble_group_css()}

/* panels: forms, expanders, cards, tables */
[data-testid="stForm"] {{ border: 1px solid var(--line) !important; border-radius: 8px !important; }}
[data-testid="stExpander"] details {{ border: 1px solid var(--line) !important; border-radius: 8px !important; }}
[data-testid="stExpander"] summary p {{ color: var(--blue); font-weight: 600; }}
[data-testid="stVerticalBlockBorderWrapper"], [data-testid="stVerticalBlock"][class*="st-key-card-"] {{
  border-radius: 8px !important; }}
[data-testid="stVerticalBlockBorderWrapper"], [data-testid="stLayoutWrapper"] > [data-testid="stVerticalBlock"] {{
  border-color: #e1dfdd !important; }}
[data-testid="stDataFrame"] {{ border: 1px solid var(--line); border-radius: 8px; }}
hr {{ border-color: var(--line) !important; margin: 6px 0 !important; }}

/* dashboard pieces */
.card-title {{ font-size: 15px; font-weight: 600; color: var(--ink); margin-bottom: 4px; }}
.big-number {{ font-size: 44px; font-weight: 700; color: var(--ink); line-height: 1.05; }}
.big-caption {{ font-size: 13px; color: var(--ink2); }}
.status-tile {{ border-left: 6px solid; border-radius: 6px; background: var(--wash); padding: 10px 14px;
  margin-bottom: 10px; }}
.status-tile .n {{ font-size: clamp(22px, 2.4vw, 36px); font-weight: 700; color: var(--ink); line-height: 1.1;
  white-space: nowrap; }}
.status-tile .t {{ font-size: clamp(11px, 0.95vw, 13px); font-weight: 600; color: var(--ink2); }}
.status-tile .share {{ font-weight: 400; font-size: 12px; }}

/* small text pieces */
.f-label {{ font-size: 12px; color: var(--ink2); margin-top: 6px; }}
.f-value {{ font-size: 14px; color: var(--ink); margin-bottom: 8px; white-space: pre-wrap; }}
.perm-head {{ font-size: 12px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--ink2); }}
.perm-name {{ font-size: 15px; font-weight: 600; color: var(--ink); }}
.perm-role {{ font-size: 14px; color: var(--ink2); }}
.perm-note {{ font-size: 12px; color: var(--ink2); margin-top: 2px; }}
.msg-ok {{ padding: 8px 12px; font-size: 14px; margin-bottom: 8px; border-radius: 6px; background: #dff6dd; color: var(--ink); }}
.msg-ok b {{ color: #107c10; margin-right: 8px; }}
</style>
"""


def draw_top_bar(person: str) -> None:
    """The blue bar across the top, with the demo controls in its left corner."""
    st.markdown(CSS + f'<div class="top-bar"><span class="top-title">{html.escape(APP_TITLE)}</span></div>',
                unsafe_allow_html=True)
    with st.container(horizontal=True, vertical_alignment="center", key="demo-bar"):
        st.markdown('<span class="demo-label">Demo · viewing as</span>', unsafe_allow_html=True)
        st.selectbox("Viewing as", list(PEOPLE), key="person", label_visibility="collapsed", width=330,
                     format_func=lambda name: f"{name} ({PEOPLE[name]['title']})")
        if st.button("Reset demo data", icon=":material/restart_alt:"):
            reset_store()
            flash("Demo data reset to the 50 sample proposals.")
            st.rerun()


def page_title(title: str) -> None:
    st.title(title)


# =============================================================================
# SECTION 7: PAGES
# One function per page. Each one only draws; the changes go through SECTION 5.
# =============================================================================

def page_dashboard(person: str) -> None:
    page_title("Dashboard")
    rows = visible_proposals(person)
    active = [p for p in rows if p["Status"] == "Active"]
    counts = {s: sum(p["Status"] == s for p in rows) for s in STATUSES}
    total = len(rows)
    budget = sum(p.get("Estimated Budget") or 0 for p in active)

    # --- Row 1: the big numbers - status donut, status counts, budget ------
    with st.container(border=True):
        st.markdown('<div class="card-title">Proposals by status</div>', unsafe_allow_html=True)
        donut_col, *tile_cols, budget_col = st.columns([2, 1, 1, 1, 1.4], vertical_alignment="center")
        with donut_col:
            st.altair_chart(status_donut(counts, total), width="content")
        for column, status in zip(tile_cols, STATUSES):
            share = f"{counts[status] / total:.0%}" if total else "0%"
            column.markdown(f'<div class="status-tile" style="border-color:{TONES[STATUS_TONES[status]]["solid"]}">'
                            f'<div class="n">{counts[status]}</div><div class="t">{status}</div>'
                            f'<div class="t share">{share} of total</div></div>', unsafe_allow_html=True)
        budget_col.markdown(f'<div class="status-tile" style="border-color:#323130">'
                            f'<div class="n">${budget / 1e6:.1f}M</div><div class="t">Active budget requested</div>'
                            f'<div class="t share">across {len(active)} active proposals</div></div>',
                            unsafe_allow_html=True)

    # --- Row 2: proposals by SFA and status | active proposals by stage -----
    left, right = st.columns(2, gap="medium")
    with left, st.container(border=True, height="stretch"):
        st.markdown('<div class="card-title">Proposals by SFA and status</div>', unsafe_allow_html=True)
        st.altair_chart(sfa_status_chart(rows), width="stretch")
    with right, st.container(border=True, height="stretch"):
        st.markdown('<div class="card-title">Active proposals by stage</div>', unsafe_allow_html=True)
        st.altair_chart(stage_chart(active), width="stretch")


def status_donut(counts: dict, total: int) -> alt.Chart:
    """Donut chart of Active / Future Potential / Rejected, with the total in the middle.
    The slices have small gaps between them, and the ones listed in POP_OUT are
    pushed outward. Angles are worked out here (0 = 12 o'clock, clockwise, in
    radians) so every piece is placed at an exact pixel position."""
    size = 196                    # pixels across, with room for the popped-out slice
    middle = size / 2             # the center point, in pixels from the left and from the top
    inner, outer = 50, 82         # ring radii, in pixels
    POP_OUT = {"Active": 8}       # slices pushed outward, and by how many pixels
    pieces, start = [], 0.0
    for status in STATUSES:
        if not counts[status]:
            continue
        sweep = 2 * math.pi * counts[status] / total
        halfway = start + sweep / 2
        push = POP_OUT.get(status, 0)
        pieces.append({"Status": status, "Proposals": counts[status], "start": start, "end": start + sweep,
                       "x": middle + push * math.sin(halfway), "y": middle - push * math.cos(halfway)})
        start += sweep
    # Keep the biggest slice centered (it's what the eye reads as the ring) and
    # move the rest by the same amount, so the total sits in the middle of the hole.
    biggest = max(pieces, key=lambda piece: piece["Proposals"])
    shift_x, shift_y = biggest["x"] - middle, biggest["y"] - middle
    for piece in pieces:
        piece["x"] -= shift_x
        piece["y"] -= shift_y
    colors = alt.Scale(domain=STATUSES, range=[TONES[STATUS_TONES[s]]["solid"] for s in STATUSES])
    ring = alt.Chart(pd.DataFrame(pieces)).mark_arc(
        innerRadius=inner, outerRadius=outer, padAngle=0.04, cornerRadius=3).encode(
        theta=alt.Theta("start:Q", scale=None), theta2="end:Q",
        x=alt.X("x:Q", scale=None), y=alt.Y("y:Q", scale=None),
        color=alt.Color("Status:N", scale=colors, legend=None),
        tooltip=["Status", "Proposals"],
    )
    words = pd.DataFrame({"text": [str(total), "proposals"], "y": [middle - 7, middle + 20], "size": [34, 13]})
    center = alt.Chart(words).mark_text(fontWeight=700, color="#323130", baseline="middle", align="center").encode(
        text="text:N", x=alt.value(middle), y=alt.Y("y:Q", scale=None),
        size=alt.Size("size:Q", scale=None, legend=None))
    return (ring + center).properties(width=size, height=size, padding=0).configure_view(stroke=None)


def sfa_status_chart(rows: list[dict]) -> alt.Chart:
    """Horizontal stacked bars: one bar per SFA, split into Active / Future Potential / Rejected."""
    pieces = []
    for sfa in SFA_OPTIONS:
        start = 0
        for status in STATUSES:
            n = sum(p["SFA"] == sfa and p["Status"] == status for p in rows)
            if n:
                pieces.append({"SFA": sfa, "Status": status, "Proposals": n, "start": start, "end": start + n})
            start += n
    if not pieces:
        return alt.Chart(pd.DataFrame({"x": []})).mark_point()
    data = pd.DataFrame(pieces)
    shown = [s for s in SFA_OPTIONS if s in set(data["SFA"])]
    totals = data.groupby("SFA", as_index=False)["end"].max()
    colors = alt.Scale(domain=STATUSES, range=[TONES[STATUS_TONES[s]]["solid"] for s in STATUSES])
    y = alt.Y("SFA:N", sort=shown, title=None, axis=alt.Axis(labelFontSize=14, labelFontWeight=600))
    x_scale = alt.Scale(domain=[0, totals["end"].max() * 1.15])  # room for the total at each bar's end
    bars = alt.Chart(data).mark_bar(size=30, stroke="#fff", strokeWidth=2).encode(
        y=y,
        x=alt.X("start:Q", title=None, scale=x_scale,
                axis=alt.Axis(tickMinStep=1, format="d", grid=False, labels=False, ticks=False)),
        x2="end:Q",
        color=alt.Color("Status:N", scale=colors,
                        legend=alt.Legend(orient="top", title=None, labelFontSize=12, symbolType="circle",
                                         columnPadding=10, symbolSize=60)),
        tooltip=["SFA", "Status", "Proposals"],
    )
    ends = alt.Chart(totals).mark_text(align="left", dx=8, fontSize=15, fontWeight=700, color="#323130").encode(
        y=y, x=alt.X("end:Q", scale=x_scale), text="end:Q")
    return (bars + ends).properties(height=50 + 52 * len(shown)).configure_view(stroke=None)  # 50 = legend


def stage_chart(active: list[dict]) -> alt.Chart:
    """Horizontal bars: how many active proposals sit at each stage."""
    data = pd.DataFrame({"Stage": STAGES, "Proposals": [sum(p["Stage"] == s for p in active) for s in STAGES]})
    x_scale = alt.Scale(domain=[0, max(data["Proposals"].max(), 1) * 1.15])
    base = alt.Chart(data).encode(
        y=alt.Y("Stage:N", sort=STAGES, title=None, axis=alt.Axis(labelLimit=220, labelFontSize=12)),
        x=alt.X("Proposals:Q", title=None, scale=x_scale,
                axis=alt.Axis(tickMinStep=1, format="d", grid=False, labels=False, ticks=False)),
        tooltip=["Stage", "Proposals"],
    )
    bars = base.mark_bar(size=16, color=BLUE, cornerRadiusEnd=4)
    labels = base.mark_text(align="left", dx=6, fontSize=13, fontWeight=600, color="#323130").encode(
        text="Proposals:Q")
    return (bars + labels).properties(height=28 * len(STAGES)).configure_view(stroke=None)


def page_proposals(person: str, archive: bool) -> None:
    page_title("Archive" if archive else "Proposal Tracker")
    rows = [p for p in visible_proposals(person) if (p["Status"] in ARCHIVED_STATUSES) == archive]
    page_key = "arch" if archive else "track"
    third = ("Status", ARCHIVED_STATUSES) if archive else ("Stage", STAGES)
    rows = filter_bar(rows, page_key, [("SFA", SFA_OPTIONS), ("Work Type", WORK_TYPES), third])
    if not rows:
        st.info("No proposals match.")
        return
    rows.sort(key=lambda p: p["Last Updated" if archive else "Date Entered"], reverse=True)
    picked = pick_from_table(rows, ARCHIVE_COLUMNS if archive else TRACKER_COLUMNS, f"{page_key}-{person}")
    if picked is not None:
        proposal_detail(person, picked)


def proposal_detail(person: str, proposal_id: int) -> None:
    proposal = get_proposal(proposal_id)
    st.divider()
    st.subheader(proposal["Title"])
    st.caption(f"Proposal {proposal['ID']} · submitted by {proposal['Principal Investigator']} "
               f"on {show_value('Date Entered', proposal['Date Entered'])} · "
               f"last updated {show_value('Last Updated', proposal['Last Updated'])}")
    left, right = st.columns(2, gap="large")
    with left:
        st.markdown("**Proposal** (written by the proposer)")
        show_fields("proposal", proposal)
    with right:
        can_edit = editable_group(person, proposal) == "evaluation"
        st.markdown("**OSDI evaluation** " + ("(you can edit this)" if can_edit else "(read-only)"))
        with st.form(f"evaluate-{proposal_id}"):
            values = form_inputs("evaluation", proposal, f"evaluate-{proposal_id}", locked=not can_edit)
            if st.form_submit_button("Save evaluation", type="primary", disabled=not can_edit):
                try:
                    changed = save_changes(person, proposal_id, values)
                    message = "Saved: " + ", ".join(changed) + "." if changed else "No changes to save."
                    if not can_see(person, proposal):
                        message += " It is now outside your view (re-routed to another SFA or work type)."
                    elif "Status" in changed:
                        message += (" It moved to the Archive." if proposal["Status"] in ARCHIVED_STATUSES
                                    else " It moved back to the Proposal Tracker.")
                    flash(message)
                    st.rerun()
                except FormError as error:
                    st.error(str(error))


def page_permissions(person: str) -> None:
    page_title("Permissions")
    widths = [2.2, 1.8, 5, 1.2]
    header = st.columns(widths, vertical_alignment="bottom")
    for column, text in zip(header, ["Person", "Role", "Sees (SFAs)", "Proposals visible"]):
        column.markdown(f'<div class="perm-head">{text}</div>', unsafe_allow_html=True)

    for name, info in PEOPLE.items():
        st.divider()
        name_col, role_col, sees_col, count_col = st.columns(widths, vertical_alignment="center")
        name_col.markdown(f'<div class="perm-name">{html.escape(name)}</div>', unsafe_allow_html=True)
        role_col.markdown(f'<div class="perm-role">{html.escape(info["title"])}</div>', unsafe_allow_html=True)
        rule = info["sees"]
        with sees_col:
            if rule == "all":
                st.markdown("".join(bubble("SFA", s) for s in SFA_OPTIONS)
                            + '<div class="perm-note">Every proposal, always (Director)</div>',
                            unsafe_allow_html=True)
            elif rule == "own":
                st.markdown(bubble("", "Own proposals only"), unsafe_allow_html=True)
            else:
                widget_key = f"sfa-perm-{slug(name)}"
                st.pills("SFAs", SFA_OPTIONS, selection_mode="multi", key=widget_key,
                         default=get_store()["access"][name], label_visibility="collapsed",
                         on_change=set_sfa_access, args=(name, widget_key))
                if "Work Type" in rule:
                    st.markdown('<div class="perm-note">Only these work types: '
                                + html.escape(", ".join(rule["Work Type"])) + "</div>", unsafe_allow_html=True)
        count_col.markdown(f'<div class="perm-name">{len(visible_proposals(name))}</div>', unsafe_allow_html=True)


def page_my_proposals(person: str) -> None:
    page_title("My Proposals")
    mine = visible_proposals(person)

    with st.expander("Submit a new proposal", icon=":material/add:"):
        with st.form("new-proposal", clear_on_submit=True):
            sfa_choice = st.selectbox("SFA (your best guess)", SFAS + [NOT_SURE], index=None,
                                      placeholder="Choose")
            values = form_inputs("proposal", None, "new")
            if st.form_submit_button("Submit proposal", type="primary"):
                try:
                    new = submit_proposal(person, values, sfa_choice or NOT_SURE)
                    flash(f"Submitted “{new['Title']}” as proposal {new['ID']} (SFA: {new['SFA']}).")
                    st.rerun()
                except FormError as error:
                    st.error(str(error))

    if not mine:
        st.info("You haven't submitted any proposals yet.")
        return
    columns = MY_COLUMNS if PROPOSERS_SEE_EVALUATION else [c for c in MY_COLUMNS if c not in ("Status", "Stage")]
    picked = pick_from_table(mine, columns, f"mine-{person}")
    if picked is None:
        return

    proposal = get_proposal(picked)
    st.divider()
    st.subheader(proposal["Title"])
    left, right = st.columns([3, 2], gap="large")
    with left:
        with st.form(f"edit-{picked}"):
            values = form_inputs("proposal", proposal, f"edit-{picked}")
            if st.form_submit_button("Save changes", type="primary"):
                try:
                    changed = save_changes(person, picked, values)
                    flash("Saved: " + ", ".join(changed) + "." if changed else "No changes to save.")
                    st.rerun()
                except FormError as error:
                    st.error(str(error))
    with right:
        st.markdown("**OSDI's evaluation** (read-only)")
        if PROPOSERS_SEE_EVALUATION:
            show_fields("evaluation", proposal)
        else:
            st.caption("OSDI does not share its evaluation with proposers.")


# =============================================================================
# SECTION 8: MAIN APP - top bar, left menu, then the chosen page
# =============================================================================

EVALUATOR_PAGES = ["Dashboard", "Proposal Tracker", "Archive"]
ADMIN_PAGES = EVALUATOR_PAGES + ["Permissions"]
PROPOSER_PAGES = ["My Proposals"]
PAGE_ICONS = {"Dashboard": ":material/space_dashboard:", "Proposal Tracker": ":material/view_list:",
              "Archive": ":material/inventory_2:", "Permissions": ":material/lock_person:",
              "My Proposals": ":material/description:"}


def pages_for(person: str) -> list[str]:
    if person in PERMISSION_ADMINS:
        return ADMIN_PAGES
    return EVALUATOR_PAGES if is_evaluator(person) else PROPOSER_PAGES


def main() -> None:
    st.set_page_config(page_title=APP_TITLE, layout="wide", initial_sidebar_state="expanded")
    if "person" not in st.session_state:
        st.session_state["person"] = DEFAULT_PERSON
    person = st.session_state["person"]
    draw_top_bar(person)

    with st.sidebar:
        pages = pages_for(person)
        page = st.radio("Pages", pages, key="page-" + "-".join(slug(p) for p in pages),
                        label_visibility="collapsed", format_func=lambda p: f"{PAGE_ICONS[p]}  {p}")

    message = st.session_state.pop("flash", None)
    if message:
        st.markdown(f'<div class="msg-ok"><b>&#10003;</b>{html.escape(message)}</div>', unsafe_allow_html=True)

    if page == "Dashboard":
        page_dashboard(person)
    elif page == "Proposal Tracker":
        page_proposals(person, archive=False)
    elif page == "Archive":
        page_proposals(person, archive=True)
    elif page == "Permissions":
        page_permissions(person)
    else:
        page_my_proposals(person)


# =============================================================================
# SECTION 9: LAUNCHER
# Streamlit apps normally start with "streamlit run file.py". This lets
# PyCharm's Run button (plain "python file.py") do the same thing: it starts
# Streamlit's server in this same process and opens your browser.
# =============================================================================

def _running_inside_streamlit() -> bool:
    try:
        from streamlit.runtime import exists
    except ImportError:
        return False
    return exists()


def _free_port(first: int = 8501) -> int:
    """First port from 8501 up that nothing else is using."""
    for port in range(first, first + 50):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            if probe.connect_ex(("127.0.0.1", port)) == 0:
                continue  # something is already answering on this port
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            try:
                probe.bind(("127.0.0.1", port))
                return port
            except OSError:
                continue
    return first


def launch() -> None:
    from streamlit.web import cli as streamlit_cli

    port = _free_port()
    url = f"http://localhost:{port}"
    print(f"\n  {APP_TITLE} is starting at {url}")
    print("  Your browser will open in a moment. Press Stop (or Ctrl+C) to quit.\n")
    threading.Timer(2.5, webbrowser.open, args=[url]).start()
    sys.argv = ["streamlit", "run", os.path.abspath(__file__),
                "--server.headless=true",          # we open the browser ourselves
                "--server.address=localhost",      # only this computer can open it
                f"--server.port={port}",
                "--browser.gatherUsageStats=false",
                "--client.toolbarMode=minimal",
                "--theme.base=light",              # light theme, blue accents
                "--theme.primaryColor=#0078d4",
                "--theme.backgroundColor=#ffffff",
                "--theme.secondaryBackgroundColor=#ffffff",
                "--theme.showWidgetBorder=true",
                "--theme.borderColor=#8a8886",
                "--theme.dataframeBorderColor=#edebe9",
                "--theme.dataframeHeaderBackgroundColor=#faf9f8",
                "--theme.baseRadius=0.25rem",
                "--theme.textColor=#323130"]
    sys.exit(streamlit_cli.main())


if __name__ == "__main__":
    if _running_inside_streamlit():
        main()      # Streamlit is running this file: draw the app
    else:
        launch()    # PyCharm or a terminal ran this file: start Streamlit

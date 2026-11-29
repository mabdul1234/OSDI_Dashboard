// APPEARANCE - the colour themes. Deep Space, NASA Classic and Paper are full palettes (src/palettes/*.css, switched
// by html[data-palette]); the others are colour variants on top of Deep Space (src/palettes/variants.css, switched by
// html[data-variant]). Components use semantic colour tokens and never name a theme, so a new theme is CSS plus one
// line in PALETTES. The choice is a personal setting (user_prefs, key "appearance"), so it follows the person.
import { cachedPref } from "./store";
import { currentPerson } from "./identity";

export const PALETTES = [
  { key: "space", name: "Deep Space", base: "space" },
  { key: "classic", name: "NASA Classic", base: "classic" },
  { key: "paper", name: "Paper", base: "paper" },
  { key: "graphite", name: "Graphite", base: "space" },
  { key: "steel", name: "Steel Blue", base: "space" },
  { key: "cyan", name: "Slate & Cyan", base: "space" },
  { key: "midnight", name: "Midnight (dark)", base: "space" },
] as const;
/** The theme everyone starts with (each person can pick another under their name, top right) */
export const DEFAULT_PALETTE = "space";
export const APPEARANCE_PREF = "appearance";

/** A saved value as a theme key (anything unknown is the default). */
export function paletteOf(value: unknown): string {
  return PALETTES.some((p) => p.key === value) ? (value as string) : DEFAULT_PALETTE;
}

export function applyPalette(key: string) {
  const theme = PALETTES.find((p) => p.key === key) ?? PALETTES[0];
  const root = document.documentElement;
  if (root.dataset.palette !== theme.base) root.dataset.palette = theme.base;
  if (theme.base === theme.key) delete root.dataset.variant;
  else if (root.dataset.variant !== theme.key) root.dataset.variant = theme.key;
}

/** Before the first paint: the default, then the opening person's saved choice if this browser has it cached. */
export function applyStartPalette() {
  applyPalette(DEFAULT_PALETTE);
  const person = currentPerson();
  if (person) applyPalette(paletteOf(cachedPref(person, APPEARANCE_PREF)));
}

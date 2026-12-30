import type { Hand } from "@/lib/score/types";

/** Canvas and shader copies of the tokens in app/globals.css. */
export const INK = {
  font: `"Instrument Sans Variable", ui-sans-serif, system-ui, sans-serif`,
  ink: "#f3f4f6",
  soft: "#b3b8c2",
  dark: "#17130e",
  wrong: "#ff5a78",
};

export const HAND_COLOUR: Record<Hand, string> = { right: "#ff9b45", left: "#5ea8ff" };
const HAND_DEEP: Record<Hand, string> = { right: "#b84f06", left: "#1c5fc0" };

/** Notes on black keys are deeper with light text, so the two rows of keys read apart. */
export const noteFill = (hand: Hand, black: boolean) => (black ? HAND_DEEP : HAND_COLOUR)[hand];
export const noteInk = (black: boolean) => (black ? "#ffffff" : INK.dark);

/** "F#4" becomes "F♯". */
export function prettyName(name: string): string {
  const [, step, accidental] = /^([A-G])([#b]*)-?\d+$/.exec(name) ?? [];
  if (!step) return name;
  const sign = accidental.replaceAll("#", "♯").replaceAll("b", "♭");
  return step + sign;
}

const NATURALS = ["C", "", "D", "", "E", "F", "", "G", "", "A", "", "B"];
/** Name of a white key, or "" for a black key, which has no name of its own. */
export const whiteKeyName = (midi: number) => NATURALS[midi % 12];

import type { Hand } from "@/lib/score/types";

/** A place on the staff to read. The right hand reads the upper staff and the left hand the lower. */
export interface StaffNote {
  /** `right:F#4`. Middle C is two of these: it is written differently for each hand. */
  id: string;
  hand: Hand;
  /** Written name with octave, as in `ScoreNote.name`. */
  name: string;
  midi: number;
}

const LETTERS = "CDEFGAB";
const SEMITONES = [0, 2, 4, 5, 7, 9, 11];

function parse(name: string) {
  const [, letter, signs, octave] = /^([A-G])([#b]*)(-?\d+)$/.exec(name)!;
  const sharps = signs.includes("b") ? -signs.length : signs.length;
  return { letter: LETTERS.indexOf(letter), sharps, octave: Number(octave) };
}

export function staffNote(hand: Hand, name: string): StaffNote {
  const { letter, sharps, octave } = parse(name);
  const midi = (octave + 1) * 12 + SEMITONES[letter] + sharps;
  return { id: `${hand}:${name}`, hand, name, midi };
}

/** Lines and spaces counted from the bottom of the piano: neighbours on the staff differ by one. */
export function staffStep(name: string): number {
  const { letter, octave } = parse(name);
  return octave * 7 + letter;
}

/** -1 for a flat, 1 for a sharp, 0 for a note without a sign. */
export const signOf = ({ name }: StaffNote) => parse(name).sharps;

/** The same place on the staff without its sharp or flat. */
export const natural = ({ hand, name }: StaffNote) => staffNote(hand, name.replace(/[#b]+/, ""));

const from = (hand: Hand, names: string) => names.split(" ").map((name) => staffNote(hand, name));

/**
 * The order notes are taught in. It starts under one still hand at middle C, then grows outwards on
 * both staves, so every new note is next to one already learned. Black keys come once the white ones
 * around them are known.
 */
export const LEARNING_ORDER: readonly StaffNote[] = [
  ...from("right", "C4 D4 E4 F4 G4"),
  ...from("left", "C4 B3 A3 G3 F3"),
  ...from("right", "A4 B4 C5"),
  ...from("left", "E3 D3 C3"),
  ...from("right", "D5 E5 F5 G5"),
  ...from("left", "B2 A2 G2"),
  ...from("right", "F#4 Bb4"),
  ...from("left", "F#3 Bb3"),
  ...from("right", "C#5 G#4 Eb4"),
  ...from("left", "C#3 G#3 Eb3"),
  ...from("right", "A5 B5 C6"),
  ...from("left", "F2 E2 D2 C2"),
];

/** How many notes the first round starts with. */
export const FIRST_NOTES = 5;

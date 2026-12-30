import { prettyName, whiteKeyName } from "@/components/stage/colours";
import { LEARNING_ORDER, natural, signOf, staffStep, type StaffNote } from "./notes";
import { knows, type Reading } from "./progress";
import type { RoundState } from "./round";

export interface Hint {
  text: string;
  /** Where to count from, and how many lines and spaces it is from there. Up is positive. */
  from: StaffNote | null;
  steps: number;
}

const COUNT = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
const isMiddleC = ({ name }: StaffNote) => name === "C4";
const called = (note: StaffNote) => (isMiddleC(note) ? "middle C" : prettyName(note.name));

/** Counts from the nearest note that is known. Middle C can always be counted from. */
export function hintFor(note: StaffNote, reading: Reading, naming: boolean): Hint {
  const place = natural(note);
  if (isMiddleC(place) && place.id === note.id)
    return {
      text: `This is middle C, on a short line of its own just ${note.hand === "right" ? "below" : "above"} the staff.`,
      from: null,
      steps: 0,
    };
  const here = staffStep(note.name);
  const distance = (other: StaffNote) => Math.abs(staffStep(other.name) - here);
  const from = LEARNING_ORDER.filter(
    (other) =>
      other.hand === note.hand &&
      signOf(other) === 0 &&
      other.id !== place.id &&
      (isMiddleC(other) || knows(reading, other)),
  ).reduce<StaffNote | null>(
    (best, other) => (best && distance(best) <= distance(other) ? best : other),
    null,
  );
  const steps = from ? here - staffStep(from.name) : 0;
  const size = Math.abs(steps);
  const way = from
    ? `${COUNT[size] ?? size} ${size === 1 ? "step" : "steps"} ${steps > 0 ? "up" : "down"} from ${called(from)}`
    : "";
  const sign = signOf(note);
  const moved = sign
    ? ` The ${sign > 0 ? "♯" : "♭"} means the very next key to the ${sign > 0 ? "right" : "left"}.`
    : "";
  const lower = way.charAt(0).toLowerCase() + way.slice(1);
  const text = naming ? `This is ${prettyName(note.name)}${way && `, ${lower}`}.` : `${way}.`;
  return { text: `${text}${moved}`, from, steps };
}

/** What the wrong key was, in a way that helps to find the right one. */
export function wrongKeyText(pressed: number, wanted: StaffNote): string {
  if (pressed % 12 === wanted.midi % 12) {
    const octaves = Math.abs(pressed - wanted.midi) / 12;
    const far = octaves === 1 ? "" : `${octaves} octaves `;
    return `Right letter, but ${far}too ${pressed > wanted.midi ? "high" : "low"}.`;
  }
  const name = whiteKeyName(pressed);
  return name ? `That was ${name}.` : "That was a black key.";
}

/** What to say about the note that is up now. "" when the learner is on their own. */
export function coachText({ notes, index, help, isNew, wrong }: RoundState, reading: Reading) {
  const note = notes[index];
  if (!note) return "";
  const slip = wrong === null ? "" : `${wrongKeyText(wrong, note)} `;
  if (!help) return slip;
  return `${slip}${isNew ? "New note. " : ""}${hintFor(note, reading, help === 2).text}`;
}

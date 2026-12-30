// Newer programs, MuseScore among them, use music fonts in which every symbol has the same number:
// https://w3c.github.io/smufl/latest/. Where the PDF kept those numbers nothing has to be recognised.
import type { Shape } from "./page.ts";

const NAMES: Record<number, string> = {
  0xe000: "brace",
  0xe044: "dot",
  0xe047: "segno",
  0xe048: "coda",
  0xe050: "clef-g",
  0xe05c: "clef-c",
  0xe062: "clef-f",
  0xe08a: "time-c",
  0xe08b: "time-cut",
  0xe0a2: "head-whole",
  0xe0a3: "head-half",
  0xe0a4: "head-black",
  0xe1e7: "dot",
  0xe240: "flag-8",
  0xe241: "flag-8",
  0xe242: "flag-16",
  0xe243: "flag-16",
  0xe244: "flag-32",
  0xe245: "flag-32",
  0xe260: "flat",
  0xe261: "natural",
  0xe262: "sharp",
  0xe263: "double-sharp",
  0xe264: "flat-flat",
  // Which of the two it is shows in how it stands on its line.
  0xe4e3: "rest-bar",
  0xe4e4: "rest-bar",
  0xe4e5: "rest-4",
  0xe4e6: "rest-8",
  0xe4e7: "rest-16",
  0xe510: "octave",
  0xe511: "octave",
  0xe512: "octave",
  0xe51c: "octave",
  0xeca5: "tempo-4",
};

/** First and last number of what is all the same to a lesson. */
const KINDS: [from: number, to: number, name: string][] = [
  [0xe4a0, 0xe4bf, "articulation"],
  [0xe4c0, 0xe4cf, "fermata"],
  [0xe520, 0xe54f, "dynamic"],
  [0xe560, 0xe5bf, "ornament"],
  [0xe630, 0xe63f, "arpeggio"],
  [0xe650, 0xe67f, "pedal"],
];

/** The numbers these fonts use. Older fonts have theirs from F000 on. */
export const isNumbered = ({ font, text }: Shape) =>
  Boolean(font) && /^[\ue000-\uecff]$/.test(text);

/** Null for a symbol the reader does not know, which must not be taken for one that looks like it. */
export function numberedName({ text }: Shape): string | null {
  const code = text.codePointAt(0)!;
  if (code >= 0xe080 && code <= 0xe089) return `digit-${code - 0xe080}`;
  return NAMES[code] ?? KINDS.find(([from, to]) => code >= from && code <= to)?.[2] ?? null;
}

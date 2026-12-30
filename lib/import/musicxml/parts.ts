import { type Hand, ImportError, type ImportWarning } from "@/lib/score/types";
import { allOf, childrenOf, find, numberOf, textOf } from "./dom";
import { handFromName, isGenericName, isPianoName } from "./words";

interface Part {
  el: Element;
  scorePart: Element | null;
  name: string;
  staves: number;
  /** Pitched notes a pianist could play. 0 for drums and empty parts. */
  notes: number;
  piano: boolean;
  /** Clef sign of each staff at the start, from staff 1. */
  clefs: string[];
  meanOctave: number;
}

export interface PlayedPart {
  el: Element;
  handOf: (staff: number) => Hand;
}

export interface Selection {
  parts: PlayedPart[];
  removed: Element[];
  warnings: ImportWarning[];
}

/** Picks what the pianist plays. The rest is listed in `removed`, still in the document. */
export function selectParts(root: Element): Selection {
  const parts = readParts(root);
  const playable = parts.filter((part) => part.notes > 0);
  if (!playable.length)
    throw new ImportError(
      "This file has no piano notes in it.",
      "Check that the score has notes for a pitched instrument, then export it again.",
    );

  const warnings: ImportWarning[] = [];
  const pair = handPair(playable);
  const chosen = pair ?? [bestPart(playable)];
  const left = parts.filter((part) => !chosen.includes(part));
  const audible = left.filter((part) => part.notes > 0 || allOf(part.el, "unpitched").length);
  if (audible.length)
    warnings.push({
      code: "extra-parts",
      message: `Only the ${chosen[0].piano ? "piano" : `${chosen[0].name || "first"}`} part is used. Left out: ${listNames(audible)}.`,
    });

  return {
    parts: pair
      ? pair.map((part, i) => ({ el: part.el, handOf: () => (i ? "left" : "right") }))
      : [{ el: chosen[0].el, handOf: handsWithin(chosen[0], warnings) }],
    removed: left.map((part) => part.el),
    warnings,
  };
}

function listNames(parts: Part[]): string {
  const names = parts.map((part) => part.name || "an unnamed part");
  if (names.length > 4) return `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`;
  return names.length > 1
    ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
    : names[0];
}

function readParts(root: Element): Part[] {
  const scoreParts = new Map(allOf(root, "score-part").map((el) => [el.getAttribute("id"), el]));
  return childrenOf(root, "part").map((el) => {
    const scorePart = scoreParts.get(el.getAttribute("id")) ?? null;
    const label = (name: string) =>
      (scorePart ? textOf(scorePart, name) : "").replace(/\s+/g, " ").trim();
    const name = label("part-name") || label("part-abbreviation");
    const instrument = scorePart ? textOf(scorePart, "score-instrument", "instrument-name") : "";
    const program = scorePart ? numberOf(scorePart, "midi-instrument", "midi-program") : null;
    const drums = scorePart && numberOf(scorePart, "midi-instrument", "midi-channel") === 10;

    let staves = 1;
    for (const value of [...allOf(el, "staves"), ...allOf(el, "staff")])
      staves = Math.max(staves, Math.min(8, Number(value.textContent) || 1));

    const clefs: string[] = [];
    for (const clef of allOf(el, "clef")) {
      const staff = Number(clef.getAttribute("number") ?? 1);
      clefs[staff - 1] ??= textOf(clef, "sign");
    }

    let notes = 0;
    let octaves = 0;
    if (!drums && clefs[0] !== "percussion")
      for (const pitch of allOf(el, "pitch")) {
        if (pitch.parentElement && find(pitch.parentElement, "cue")) continue;
        notes += 1;
        octaves += (numberOf(pitch, "octave") ?? 4) + "CDEFGAB".indexOf(textOf(pitch, "step")) / 7;
      }

    return {
      el,
      scorePart,
      name,
      staves,
      notes,
      clefs,
      meanOctave: notes ? octaves / notes : 0,
      piano:
        isPianoName(name) ||
        (isPianoName(instrument) &&
          (!name || isGenericName(name) || handFromName(name) !== null)) ||
        ((!name || isGenericName(name)) && program !== null && program >= 1 && program <= 8),
    };
  });
}

/** Two single-staff parts that are really the two hands of one piano. */
function handPair(parts: Part[]): [Part, Part] | null {
  const singles = parts.filter((part) => part.staves === 1);
  const right = singles.find((part) => handFromName(part.name) === "right");
  const left = singles.find((part) => handFromName(part.name) === "left");
  if (right && left) return [right, left];
  if (parts.some((part) => part.staves > 1)) return null;

  const pianos = singles.filter((part) => part.piano);
  const [a, b] =
    pianos.length >= 2
      ? pianos
      : parts.length === 2 && parts.every((part) => part.piano || isGenericName(part.name))
        ? parts
        : [];
  if (!a || !b) return null;
  const swapped = a.clefs[0] === "F" && b.clefs[0] !== "F" && a.meanOctave < b.meanOctave;
  return swapped ? [b, a] : [a, b];
}

function bestPart(parts: Part[]): Part {
  const rank = (part: Part) =>
    (part.piano ? 4 : 0) + (part.staves === 2 ? 2 : part.staves > 2 ? 1 : 0);
  return parts.reduce((best, part) => {
    const difference = rank(part) - rank(best);
    // Two pianos rank the same: keep the first. Otherwise a busier line is a better guess.
    return difference > 0 || (difference === 0 && rank(part) === 0 && part.notes > best.notes * 2)
      ? part
      : best;
  });
}

function handsWithin(part: Part, warnings: ImportWarning[]): (staff: number) => Hand {
  if (part.staves === 2) return (staff) => (staff === 2 ? "left" : "right");

  if (part.staves === 1) {
    const hand: Hand = part.clefs[0] === "F" ? "left" : "right";
    const octaves = allOf(part.el, "octave").map((el) => Number(el.textContent));
    if (Math.min(...octaves) <= 2 && Math.max(...octaves) >= 5)
      warnings.push({
        code: "hands-guessed",
        message: `This music is written on one staff, so every note is given to the ${hand} hand.`,
      });
    return () => hand;
  }

  warnings.push({
    code: "hands-guessed",
    message: `This music is written on ${part.staves} staves, so check which hand plays the middle notes.`,
  });
  return (staff) => {
    if (staff <= 1) return "right";
    return staff >= part.staves || part.clefs[staff - 1] === "F" ? "left" : "right";
  };
}

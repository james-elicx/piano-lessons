import type { Finger, Score, ScoreNote } from "@/lib/score/types";
import { momentsOf, solve } from "./solve";

const HANDS = ["left", "right"] as const;

/**
 * Gives every note a finger. Printed fingers are kept and the rest are fitted around them. A bar
 * that is played more than once gets the same fingers every time.
 */
export function assignFingering(score: Score): Score {
  const printed = (note: ScoreNote) => (note.fingerSource === "score" && note.finger) || 0;
  const chosen = new Map<ScoreNote, number>();
  for (const hand of HANDS) {
    const moments = momentsOf(score.notes, hand);
    let fingers = solve(moments, hand, printed);

    // The first time a written note is played decides. Fit everything else around those.
    const firstTime = new Map<string, number>();
    let repeats = false;
    for (const { keys } of moments) {
      for (const note of keys.flatMap((key) => key.notes)) {
        const before = firstTime.get(note.sourceId);
        if (before === undefined) firstTime.set(note.sourceId, fingers.get(note)!);
        else if (before !== fingers.get(note)) repeats = true;
      }
    }
    if (repeats) {
      const passes = new Map<string, number>();
      for (const { sourceId, hand: owner } of score.notes)
        if (owner === hand) passes.set(sourceId, (passes.get(sourceId) ?? 0) + 1);
      fingers = solve(
        moments,
        hand,
        (note) =>
          printed(note) || (passes.get(note.sourceId)! > 1 ? firstTime.get(note.sourceId)! : 0),
      );
    }
    for (const [note, finger] of fingers) chosen.set(note, finger);
  }
  return {
    ...score,
    notes: score.notes.map((note) =>
      printed(note)
        ? note
        : { ...note, finger: chosen.get(note) as Finger, fingerSource: "auto" as const },
    ),
  };
}

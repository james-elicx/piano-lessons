import { describe, expect, test } from "vite-plus/test";
import { demoStudy } from "@/components/sheet/demo-piece";
import { noteNames } from "@/components/sheet/note-names";
import type { ScoreNote } from "@/lib/score/types";

describe("names in the noteheads", () => {
  const { score } = demoStudy();
  const named = (change: Partial<ScoreNote>) =>
    noteNames({ ...score, notes: [{ ...score.notes[0], sourceId: "a", ...change }] }).get("a");

  test("are the written ones, without the octave", () => {
    expect(named({ name: "C4" })).toBe("C");
    expect(named({ name: "F#5" })).toBe("F♯");
    // The key is the same as A sharp, but that is not what the sheet says.
    expect(named({ name: "Bb3" })).toBe("B♭");
  });

  test("are only on notes to strike: not on the end of a tie or a decoration", () => {
    const names = noteNames(score);
    const tied = score.notes.find((note) => note.tiedIds.length)!;
    expect(names.has(tied.sourceId)).toBe(true);
    expect(names.has(tied.tiedIds[0])).toBe(false);
    expect(named({ grace: true })).toBeUndefined();
  });
});

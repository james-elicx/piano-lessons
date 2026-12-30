// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import { assignFingering } from "@/lib/fingering";
import { importMusicXml } from "@/lib/import/musicxml";
import type { Hand } from "@/lib/score/types";

/** Pieces whose printed right-hand fingering is the customary one. Editions differ on the rest. */
test.each<[file: string, hand: Hand, agreement: number]>([
  ["c-major-warm-up", "right", 1],
  ["c-major-warm-up", "left", 1],
  ["ode-to-joy", "right", 1],
  ["fur-elise", "right", 0.9],
  ["minuet-in-g", "right", 0.9],
])("%s, %s hand: finds the printed fingering without seeing it", (file, hand, agreement) => {
  const xml = readFileSync(`public/starters/${file}.musicxml`, "utf8");
  const { score } = importMusicXml(xml, file);
  const bare = {
    ...score,
    notes: score.notes.map((note) => ({ ...note, finger: undefined, fingerSource: undefined })),
  };
  const found = assignFingering(bare).notes;
  const printed = score.notes.flatMap((note, i) =>
    note.hand === hand && note.fingerSource === "score" ? [{ want: note.finger, i }] : [],
  );
  expect(printed.length).toBeGreaterThan(20);
  const same = printed.filter(({ want, i }) => found[i].finger === want).length;
  expect(same / printed.length).toBeGreaterThanOrEqual(agreement);
});

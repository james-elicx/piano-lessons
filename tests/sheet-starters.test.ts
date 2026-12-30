// @vitest-environment jsdom
import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import { withFingering } from "@/components/sheet/fingering";
import { loadEngraver } from "@/components/sheet/load-engraver";
import { SheetTimeline } from "@/components/sheet/timeline";
import { writtenTimes } from "@/components/sheet/written-times";
import { assignFingering } from "@/lib/fingering";
import { importMusicXml } from "@/lib/import/musicxml";

const starters = readdirSync("public/starters").filter((name) => name.endsWith(".musicxml"));

test.each(starters)("%s: the cursor meets every note of the score on paper", async (name) => {
  const piece = importMusicXml(readFileSync(`public/starters/${name}`, "utf8"), name);
  const score = assignFingering(piece.score);
  const sheet = (await loadEngraver()).engrave({
    musicxml: withFingering(piece.musicxml, score),
    width: 1240,
    height: 280,
    zoom: 1,
  });
  const timeline = new SheetTimeline(score, sheet, writtenTimes(piece.musicxml));
  for (const note of score.notes) {
    const position = timeline.at(note.onset)!;
    const head = sheet.systems[position.system].heads[note.sourceId];
    expect(head, `${note.name} in bar ${note.measure}`).toBeDefined();
    if (!note.grace) expect(Math.abs(head.x - position.x)).toBeLessThan(sheet.space * 1.6);
  }
});

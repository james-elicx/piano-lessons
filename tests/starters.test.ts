// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vite-plus/test";
import { importMusicXml } from "@/lib/import/musicxml";
import { STARTERS } from "@/lib/library/starters";
import { TempoMap } from "@/lib/score/time";
import { PIECES } from "@/scripts/starters/pieces";
import { engrave } from "@/scripts/starters/shorthand";
import { inspect } from "./midi-file-tools";

const fileOf = (path: string) => readFileSync(`public${path}`, "utf8");

describe.each(STARTERS)("$title", ({ id, file, title, composer, seconds }) => {
  test("is written correctly, bar by bar and voice by voice", () => {
    const { problems, notes } = inspect(fileOf(file));
    expect(problems).toEqual([]);
    expect(new Set(notes.filter((n) => n.midi !== null).map((n) => n.staff))).toEqual(
      new Set([1, 2]),
    );
  });

  test("imports without warnings, with fingering and a tempo", () => {
    const { score } = importMusicXml(fileOf(file), file);
    expect(score.warnings).toEqual([]);
    expect(score.title).toBe(title);
    expect(score.composer).toBe(composer);
    expect(Math.round(new TempoMap(score.tempos).toSeconds(score.length))).toBe(seconds);
    for (const hand of ["left", "right"]) {
      const notes = score.notes.filter((note) => note.hand === hand);
      expect(notes.filter((note) => note.finger).length).toBeGreaterThan(5);
    }
  });

  test("matches the music typed in scripts/starters", () => {
    expect(fileOf(file)).toBe(engrave(PIECES[id]));
  });
});

test("Für Elise plays its first strain twice, each time with its own ending", () => {
  const { score } = importMusicXml(fileOf("/starters/fur-elise.musicxml"), "fur-elise.musicxml");
  expect(score.measures).toHaveLength(18);
  // The short first ending and the upbeat make one bar together.
  expect(score.measures[8].length + score.measures[9].length).toBe(1.5);
  expect(score.length).toBe(0.5 + 7 * 1.5 + 1 + (0.5 + 7 * 1.5 + 1.5));
});

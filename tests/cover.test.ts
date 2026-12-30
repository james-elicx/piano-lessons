import { readFileSync } from "node:fs";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it, test } from "vite-plus/test";
import { coloursOf, drawCoverArt } from "@/lib/cover/draw";
import { openingOf } from "@/lib/cover/opening";
import { openingIn } from "@/lib/cover/opening-in";
import { STARTERS } from "@/lib/library/starters";
import { midiFile } from "./midi-file-tools";

const note = (step: string, change = "", octave = 4) =>
  `<note>${change.includes("<chord/>") ? "<chord/>" : ""}<pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>2</duration>${change.replace("<chord/>", "")}</note>`;
const score = (bars: string[], attributes = "") =>
  `<?xml version="1.0"?><score-partwise><part id="P1">${bars
    .map(
      (bar, i) =>
        `<measure number="${i + 1}">${i ? "" : `<attributes><divisions>2</divisions>${attributes}</attributes>`}${bar}</measure>`,
    )
    .join("")}</part></score-partwise>`;

test.each(STARTERS)("$id has the cover of its music", ({ id, file, composer }) => {
  // Stale after a change? Run: node scripts/starters/covers.ts
  const svg = drawCoverArt(openingOf(readFileSync(`public${file}`, "utf8")), composer);
  expect(readFileSync(`public/starters/covers/${id}.svg`, "utf8")).toBe(svg);
  expect(svg).not.toMatch(/NaN|undefined|Infinity/);
});

describe("the first notes of a piece", () => {
  it("are in beats, with chords together, ties joined and the left hand marked", () => {
    const right = [
      note("C"),
      note("E", "<chord/>"),
      note("G", '<tie type="start"/><staff>1</staff>'),
    ].join("");
    const left = `<backup><duration>4</duration></backup>${note("C", "<staff>2</staff>", 3)}`;
    const opening = openingOf(
      score(
        [right + left, note("G", '<tie type="stop"/>') + note("A")],
        "<time><beats>2</beats><beat-type>4</beat-type></time>",
      ),
    )!;
    expect(opening.bar).toBe(2);
    expect(opening.notes).toEqual([
      { onset: 0, length: 1, step: 21, left: true },
      { onset: 0, length: 1, step: 28, left: false },
      { onset: 0, length: 1, step: 30, left: false },
      { onset: 1, length: 2, step: 32, left: false },
      { onset: 3, length: 1, step: 33, left: false },
    ]);
  });

  it("say whether it is in minor and in threes", () => {
    const bar = ["A", "C", "E"].map((step) => note(step)).join("");
    const waltz =
      "<key><fifths>0</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time>";
    expect(openingOf(score([bar, bar + note("A", "", 2)], waltz))).toMatchObject({
      minor: true,
      inThrees: true,
    });
    expect(openingOf(score([bar, note("C", "", 2)], waltz))).toMatchObject({ minor: false });
  });

  it("come out of every kind of file that can be uploaded", async () => {
    const xml = score([["C", "D", "E", "F"].map((step) => note(step)).join("")]);
    const expected = openingOf(xml);
    expect(expected?.notes).toHaveLength(4);
    expect(await openingIn(strToU8(xml))).toEqual(expected);
    expect(await openingIn(zipSync({ "score.xml": strToU8(xml) }))).toEqual(expected);
    const played = [60, 62, 64, 65, 67].map((midi, start) => ({
      midi,
      start,
      length: 1,
      staff: 1,
    }));
    const midi = new Uint8Array(midiFile({ tracks: [{ notes: played }], bpm: 100 }));
    expect((await openingIn(midi))?.notes).toHaveLength(5);
  });

  it("are missing from a damaged file, which still gets a cover", async () => {
    expect(await openingIn(strToU8("PK\u0003\u0004 not a zip"))).toBeNull();
    expect(await openingIn(strToU8("<html>"))).toBeNull();
    expect(drawCoverArt(null, "Ann")).toMatch(/^<svg .*<path .*<\/svg>$/);
  });
});

describe("colours", () => {
  it("belong to a composer, however the name is written", () => {
    expect(coloursOf("J. S. Bach")).toBe(coloursOf("Johann Sebastian Bach"));
    expect(coloursOf("Bach")).not.toBe(coloursOf("Frédéric Chopin"));
  });
});

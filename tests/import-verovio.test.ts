// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { Midi } from "@tonejs/midi";
import { VerovioToolkit } from "verovio/esm";
import createVerovioModule from "verovio/wasm";
import { beforeAll, describe, expect, test } from "vite-plus/test";
import { importMusicXml } from "@/lib/import/musicxml";
import type { ImportedPiece } from "@/lib/score/types";
import {
  attributes,
  backup,
  endingStart,
  endingStop,
  line,
  note,
  repeatEnd,
  repeatStart,
  score,
} from "./fixtures/musicxml/build";

/** Verovio engraves the sheet, and is also an independent reading of the same music. */
let verovio: VerovioToolkit;
beforeAll(async () => {
  verovio = new VerovioToolkit(await createVerovioModule());
});

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/musicxml/${name}`, `file://${__dirname}/`), "utf8");

function engravedIds(piece: ImportedPiece): Set<string> {
  verovio.setOptions({ breaks: "auto", svgViewBox: true });
  expect(verovio.loadData(piece.musicxml)).toBeTruthy();
  const ids = new Set<string>();
  for (let page = 1; page <= verovio.getPageCount(); page++)
    for (const [, id] of verovio.renderToSVG(page).matchAll(/<g [^>]*?\bid="([^"]+)"/g))
      ids.add(id);
  return ids;
}

function expectEveryIdEngraved(piece: ImportedPiece) {
  const ids = engravedIds(piece);
  const wanted = [
    ...piece.score.measures.map((m) => m.sourceId),
    ...piece.score.notes.flatMap((n) => [n.sourceId, ...n.tiedIds]),
  ];
  expect(wanted.filter((id) => !ids.has(id))).toEqual([]);
}

/** "beat midi length" of every sounding note, in twelfths of a quarter: Verovio cuts a tick off. */
function heardByVerovio(piece: ImportedPiece): string[] {
  verovio.loadData(piece.musicxml);
  const midi = new Midi(Uint8Array.from(atob(verovio.renderToMIDI()), (c) => c.charCodeAt(0)));
  const ppq = midi.header.ppq;
  return midi.tracks
    .flatMap((track) => track.notes)
    .map((n) => entry(n.ticks / ppq, n.midi, n.durationTicks / ppq))
    .sort();
}
const entry = (beat: number, midi: number, length: number) =>
  `${twelfths(beat).padStart(5, "0")} ${midi} ${twelfths(length)}`;
const twelfths = (beats: number) => String(Math.round(beats * 12));
const heardByUs = (piece: ImportedPiece) =>
  piece.score.notes
    .filter((n) => !n.grace)
    .map((n) => entry(n.onset, n.midi, n.duration))
    .sort();

/** What Verovio plays differently on purpose: grace notes on the beat, and no jumps to a coda. */
const comparable = (xml: string) =>
  xml
    .replace(/<note[^>]*>\s*<grace[\s\S]*?<\/note>/g, "")
    .replace(/<direction[ >][\s\S]*?<\/direction>/g, "");

test.each(["musescore-waltz.musicxml", "dolet-song.musicxml"])("%s", (name) => {
  expectEveryIdEngraved(importMusicXml(fixture(name), name));
  const piece = importMusicXml(comparable(fixture(name)), name);
  // Lengths are left out: Verovio holds a tie from the first ending into the second.
  const struck = (entries: string[]) => entries.map((text) => text.split(" ", 2).join(" ")).sort();
  expect(struck(heardByUs(piece))).toEqual(struck(heardByVerovio(piece)));
});

test("two single-staff parts are engraved as one system", () => {
  const piece = importMusicXml(
    score([
      { name: "Left Hand", bars: [attributes({ clefs: ["F"] }) + line("C3:4"), line("G2:4")] },
      { name: "Right Hand", bars: [attributes() + line("C5:4"), line("D5:4")] },
    ]),
    "hands.musicxml",
  );
  expectEveryIdEngraved(piece);
  expect(heardByUs(piece)).toEqual(heardByVerovio(piece));
});

test("notes that are left out do not break the sheet, and long rests show every bar", () => {
  const rest = `<note><rest measure="yes"/><duration>16</duration><voice>1</voice></note>`;
  const longRest = `<attributes><measure-style><multiple-rest>3</multiple-rest></measure-style></attributes>`;
  const piece = importMusicXml(
    score([
      {
        bars: [
          attributes() + line("C4:2") + note("E4", 8, { type: "half", cue: true }),
          longRest + rest,
          rest,
          rest,
          note("D4", 8, { type: "half", attributes: 'print-object="no"' }) + line("F4:2"),
        ],
      },
    ]),
    "rests.musicxml",
  );
  expect(piece.score.measures).toHaveLength(5);
  expectEveryIdEngraved(piece);
});

test("repeats and endings are played in the same order", () => {
  const piece = importMusicXml(
    score([
      {
        bars: [
          attributes() + line("C4:4"),
          repeatStart + line("D4:2 E4:2"),
          endingStart("1") + line("F4:4") + endingStop("1"),
          endingStart("2") + line("G4:4") + endingStop("2", false),
          repeatStart + line("A4:4"),
          line("B4:4") + repeatEnd(),
          line("C5:4"),
        ],
      },
    ]),
    "repeats.musicxml",
  );
  expect(heardByUs(piece)).toEqual(heardByVerovio(piece));
});

/** Small seeded generator, so a failure can be repeated. */
function random(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return Math.floor((state / 2147483648) * below);
  };
}

describe("random two-hand music with several voices", () => {
  const names = ["C", "D", "Eb", "F", "F#", "G", "A", "Bb"];
  const divisions = 24;
  const lengths: [number, string, number, [number, number]?][] = [
    [4, "whole", 0],
    [2, "half", 0],
    [1.5, "quarter", 1],
    [1, "quarter", 0],
    [0.5, "eighth", 0],
    [0.25, "16th", 0],
    [1 / 3, "eighth", 0, [3, 2]],
  ];

  test.each(Array.from({ length: 25 }, (_, i) => i + 1))("seed %i", (seed) => {
    const next = random(seed * 7919);
    const expected: string[] = [];

    /** Fills one 4/4 bar. Every voice has its own octave, so no two share a key. */
    const voice = (bar: number, octave: number, number: number, staff: number) => {
      let at = 0;
      let xml = "";
      while (at < 4 - 1e-9) {
        const fits = lengths.filter(([length, , , tuplet]) =>
          tuplet ? Number.isInteger(at) : at % length === 0 && at + length <= 4,
        );
        const [length, type, dots, tuplet] = fits[next(fits.length)];
        for (let i = 0; i < (tuplet ? 3 : 1); i++) {
          const start = next(3);
          const chord =
            next(6) === 0
              ? ["R"]
              : names.slice(start, start + 1 + next(3) * 2).filter((_, k) => k % 2 === 0);
          xml += chord
            .map((name, k) => {
              const pitch = name === "R" ? "R" : `${name}${octave}`;
              const text = note(pitch, length * divisions, {
                type,
                dots,
                tuplet,
                voice: number,
                staff,
                chord: k > 0,
              });
              if (!tuplet || k || i === 1) return text;
              const mark = `<notations><tuplet type="${i ? "stop" : "start"}"/></notations>`;
              return text.replace("</note>", `${mark}</note>`);
            })
            .join("");
          for (const name of chord)
            if (name !== "R")
              expected.push(entry(bar * 4 + at, midiOf(`${name}${octave}`), length));
          at = Math.round((at + length) * divisions) / divisions;
        }
      }
      return xml;
    };

    const bars = Array.from({ length: 6 }, (_, bar) =>
      [
        bar ? "" : attributes({ divisions, staves: 2 }),
        voice(bar, 5, 1, 1),
        backup(96),
        voice(bar, 4, 2, 1),
        backup(96),
        voice(bar, 3, 5, 2),
        backup(96),
        voice(bar, 2, 6, 2),
      ].join(""),
    );
    const piece = importMusicXml(score([{ bars }]), "random.musicxml");
    expect(heardByUs(piece)).toEqual(expected.sort());
    expect(heardByUs(piece)).toEqual(heardByVerovio(piece));
    expect(piece.score.measures.every((m) => m.length === 4)).toBe(true);
    expect(piece.score.warnings.map((w) => w.code)).toEqual(["tempo-assumed"]);
    expectEveryIdEngraved(piece);
  });
});

function midiOf(name: string): number {
  const steps: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const alter = name.includes("#") ? 1 : name.slice(1).includes("b") ? -1 : 0;
  return (Number(name.at(-1)) + 1) * 12 + steps[name[0]] + alter;
}

// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import { importMusicXml } from "@/lib/import/musicxml";
import { odeToJoy } from "@/lib/dev/fixture";
import { ImportError } from "@/lib/score/types";
import { attributes, backup, line, note, score } from "./fixtures/musicxml/build";

const load = (xml: string, name = "piece.musicxml") => importMusicXml(xml, name);
const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/musicxml/${name}`, `file://${__dirname}/`), "utf8");
const codes = (piece: { score: { warnings: { code: string }[] } }) =>
  piece.score.warnings.map((w) => w.code);
const piano = (right = "C5:4", left = "C3:4") =>
  attributes({ staves: 2 }) +
  line(right, { staff: 1 }) +
  backup(16) +
  line(left, { staff: 2, voice: 5 });

test("a MuseScore piano piece keeps its title, pickup, endings, speed and fingers", () => {
  const { score: piece } = load(fixture("musescore-waltz.musicxml"));
  expect(piece).toMatchObject({ title: "Little Waltz", composer: "Test Composer", warnings: [] });
  expect(piece.measures.map((m) => m.number).join(" ")).toBe("0 1 2 3 4 5 1 2 3 4 6 7 8 9");
  expect(piece.measures[0].length).toBe(1);
  expect(piece.tempos).toEqual([{ onset: 0, bpm: 144 }]);
  // The low G is tied from bar 4 into bar 5 the first time only.
  const low = piece.notes.filter((n) => n.name === "G2" && n.duration > 2);
  expect(low.map((n) => n.duration)).toEqual([4, 3]);
  const sixth = piece.notes.filter((n) => n.measure === 10 && n.hand === "right");
  expect(sixth.map((n) => [n.name, n.finger])).toEqual([
    ["B4", 1],
    ["D5", 2],
    ["G5", 5],
  ]);
  expect(sixth[0].velocity).toBeGreaterThan(piece.notes[0].velocity);
});

test("the shared development fixture imports to the score it promises", () => {
  const { score: promised, musicxml } = odeToJoy();
  const { score: piece } = load(musicxml);
  const facts = (from: typeof piece) =>
    from.notes.map((n) => [n.midi, n.name, n.onset, n.duration, n.hand, n.finger, n.measure]);
  expect(facts(piece)).toEqual(facts(promised));
  expect(piece.tempos).toEqual(promised.tempos);
  expect(piece.length).toBe(promised.length);
});

test("a song keeps the piano, and the marks that only the voice part had", () => {
  const piece = load(fixture("dolet-song.musicxml"));
  expect(piece.score.title).toBe("Evening Song");
  expect(piece.score.warnings).toEqual([
    { code: "extra-parts", message: "Only the piano part is used. Left out: Voice." },
  ]);
  expect(piece.score.measures.map((m) => m.number).join(" ")).toBe("1 2 3 4 5 2 3 6");
  expect(piece.score.tempos).toEqual([
    { onset: 0, bpm: 92 },
    { onset: 12, bpm: 120 },
    { onset: 20, bpm: 92 },
    { onset: 28, bpm: 120 },
  ]);
  expect(piece.musicxml).not.toContain("Voice");
  expect(piece.musicxml.match(/<part /g)).toHaveLength(1);
  expect(piece.musicxml).toContain("<segno/>");
  expect(piece.score.measures[1].sectionStart).toBe(true);
});

test("a tempo change inside a bar of a left-out part stays where it was", () => {
  const voice = attributes() + line("C5:2") + `<sound tempo="60"/>` + line("D5:2");
  const slow = load(
    score([
      { name: "Voice", bars: [`<sound tempo="100"/>${voice}`] },
      { name: "Piano", bars: [piano()] },
    ]),
  );
  expect(slow.score.tempos).toEqual([
    { onset: 0, bpm: 100 },
    { onset: 2, bpm: 60 },
  ]);
});

test("the piano is found by name or staves, wherever it is in the score", () => {
  const single = (text: string) => attributes() + line(text);
  const band = load(
    score([
      { name: "Flute", bars: [single("C6 D6 E6 F6")] },
      { name: "Klavier", bars: [piano()] },
      { name: "Bass Guitar", bars: [single("C2:4")] },
    ]),
  );
  expect(band.score.notes.map((n) => n.name)).toEqual(["C3", "C5"]);
  expect(band.score.warnings[0].message).toContain("Flute and Bass Guitar");
  const unnamed = load(
    score([
      { name: "Flute", bars: [single("C6 D6 E6 F6")] },
      { name: "Accompaniment", bars: [piano()] },
    ]),
  );
  expect(unnamed.score.notes).toHaveLength(2);
});

test("two single-staff parts become two hands", () => {
  const right = { bars: [attributes() + line("C5:4")] };
  const left = { bars: [attributes({ clefs: ["F"] }) + line("C3:4")] };
  const hands = (first: string, second: string, swap = false) => {
    const parts = [
      { ...right, name: first },
      { ...left, name: second },
    ];
    return load(score(swap ? parts.reverse() : parts)).score.notes.map(
      (n) => `${n.name} ${n.hand}`,
    );
  };
  const expected = ["C3 left", "C5 right"];
  expect(hands("Piano RH", "Piano LH")).toEqual(expected);
  expect(hands("Right Hand", "Left Hand", true)).toEqual(expected);
  expect(hands("Piano", "Piano")).toEqual(expected);
  expect(hands("", "")).toEqual(expected);
  // A violin and a cello are not two hands.
  expect(hands("Violin", "Cello")).toHaveLength(1);
});

test("a single staff goes to the hand its clef suggests", () => {
  const bass = load(score([{ bars: [attributes({ clefs: ["F"] }) + line("C3:4")] }]));
  expect(bass.score.notes[0].hand).toBe("left");
  expect(codes(bass)).not.toContain("hands-guessed");
  const wide = load(score([{ bars: [attributes() + line("C2:2 C6:2")] }]));
  expect(wide.score.notes.map((n) => n.hand)).toEqual(["right", "right"]);
  expect(codes(wide)).toContain("hands-guessed");
});

test("three staves give the lowest to the left hand, with a warning", () => {
  const bar =
    attributes({ staves: 3, clefs: ["G", "G", "F"] }) +
    line("C6:4", { staff: 1 }) +
    backup(16) +
    line("C5:4", { staff: 2, voice: 5 }) +
    backup(16) +
    line("C3:4", { staff: 3, voice: 9 });
  const piece = load(score([{ bars: [bar] }]));
  expect(piece.score.notes.map((n) => n.hand)).toEqual(["left", "right", "right"]);
  expect(codes(piece)).toContain("hands-guessed");
});

test("ids are unique even when the file's own ids clash", () => {
  const twice = note("C4", 8, { attributes: 'id="same"' });
  const piece = load(score([{ bars: [attributes() + twice + twice] }]));
  const ids = [...piece.musicxml.matchAll(/<note[^>]* id="([^"]+)"/g)].map((m) => m[1]);
  expect(new Set(ids).size).toBe(2);
  expect(piece.score.notes.map((n) => n.sourceId)).toEqual(ids);
});

test("measure-by-measure (timewise) files, namespaces and prefixes are understood", () => {
  const bars = ["C4:4", "D4:4"].map((text, i) => (i ? "" : attributes()) + line(text));
  const list = `<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>`;
  const timewise = `<score-timewise version="3.1">${list}${bars.map((bar, i) => `<measure number="${i + 1}"><part id="P1">${bar}</part></measure>`).join("")}</score-timewise>`;
  const names = (xml: string) => load(xml).score.notes.map((n) => `${n.name} ${n.onset}`);
  expect(names(timewise)).toEqual(["C4 0", "D4 4"]);
  expect(load(timewise).musicxml).toContain("<score-partwise");

  const plain = score([{ bars }]);
  const spaced = plain.replace(
    "<score-partwise",
    '<score-partwise xmlns="http://www.musicxml.org/ns"',
  );
  expect(names(spaced)).toEqual(["C4 0", "D4 4"]);
  const prefixed = plain
    .replace(/<(\/?)([a-z])/g, "<$1mx:$2")
    .replace("<mx:score-partwise", '<mx:score-partwise xmlns:mx="http://www.musicxml.org/ns"');
  expect(names(prefixed)).toEqual(["C4 0", "D4 4"]);
});

test("titles fall back from the work to the credits to the file name", () => {
  const title = (header: string, file = "folder/My_Song.mxl") =>
    load(score([{ bars: [piano()] }], header), file).score.title;
  const credit = (text: string, attrs: string) =>
    `<credit page="1"><credit-words ${attrs}>${text}</credit-words></credit>`;
  expect(
    title("<work><work-title>Work</work-title></work><movement-title>Movement</movement-title>"),
  ).toBe("Work");
  expect(
    title(
      "<work><work-title>Untitled score</work-title></work><movement-title>Movement</movement-title>",
    ),
  ).toBe("Movement");
  expect(
    title(
      credit("Big", 'font-size="24" justify="center"') +
        credit("small", 'font-size="10" justify="right"'),
    ),
  ).toBe("Big");
  expect(title(credit("Copyright", 'font-size="8" justify="center"'))).toBe("My Song");
});

test("a damaged file imports or fails clearly, and never crashes or hangs", () => {
  for (const name of ["musescore-waltz.musicxml", "dolet-song.musicxml"])
    for (let seed = 1; seed <= 60; seed++) {
      const doc = new DOMParser().parseFromString(fixture(name), "application/xml");
      const all = Array.from(doc.querySelectorAll("part *"));
      for (let i = 0; i < 12; i++) {
        const el = all[(seed * 7919 + i * 104729) % all.length];
        if (i % 3) el.remove();
        else if (!el.firstElementChild)
          el.textContent = ["-3", "0", "abc", "99999"][(seed + i) % 4];
      }
      try {
        const piece = load(new XMLSerializer().serializeToString(doc)).score;
        expect(piece.notes.every((n) => n.duration > 0 && n.onset >= 0)).toBe(true);
        expect(piece.length).toBeGreaterThan(0);
      } catch (error) {
        expect(error).toBeInstanceOf(ImportError);
      }
    }
});

test("a long piano score imports quickly", () => {
  const right = Array.from({ length: 16 }, (_, i) => `${"CDEFGABC"[i % 8]}5:0.25`).join(" ");
  const left = Array.from({ length: 8 }, () => "C3+E3+G3:0.5").join(" ");
  const first = piano(right, left);
  const rest = first.replace(/<attributes>.*?<\/attributes>/, "");
  const xml = score([{ bars: [first, ...Array.from({ length: 199 }, () => rest)] }]);
  const started = performance.now();
  expect(load(xml).score.notes).toHaveLength(200 * 40);
  // jsdom is several times slower than a browser.
  expect(performance.now() - started).toBeLessThan(4000);
});

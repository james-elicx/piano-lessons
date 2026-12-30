import { describe, expect, test } from "vite-plus/test";
import { helpfulFingers, withFingering, withoutFingering } from "@/components/sheet/fingering";
import { writtenTimes } from "@/components/sheet/written-times";
import { odeToJoy } from "@/lib/dev/fixture";
import type { Finger, Score, ScoreNote } from "@/lib/score/types";

/** A right-hand line in quarter notes, "C4 1" per note, repeated to fill `bars`. */
function line(text: string, bars: number, pass = 1): Score {
  const tokens = text.split("|").map((token) => token.trim().split(" "));
  const steps: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const notes = Array.from({ length: bars * 4 }, (_, i): ScoreNote => {
    const [name, finger] = tokens[i % tokens.length];
    return {
      id: `n${i}@${pass}`,
      sourceId: `n${i}`,
      tiedIds: [],
      midi: 12 * (Number(name[1]) + 1) + steps[name[0]],
      name,
      onset: i,
      duration: 1,
      hand: "right",
      finger: Number(finger) as Finger,
      fingerSource: "auto",
      velocity: 0.7,
      measure: Math.floor(i / 4),
    };
  });
  return {
    ...odeToJoy().score,
    notes,
    measures: Array.from({ length: bars }, (_, index) => ({
      index,
      sourceIndex: index,
      sourceId: `m${index}`,
      number: String(index + 1),
      onset: index * 4,
      length: 4,
      pass,
    })),
  };
}
const xmlOf = (score: Score) =>
  score.notes.map((note) => `<note id="${note.sourceId}"><duration>1</duration></note>`).join("");

describe("generated fingers", () => {
  test("a short simple tune gets them all, except on repeated keys", () => {
    const helpful = helpfulFingers(line("C4 1 | D4 2 | E4 3 | E4 3", 2));
    expect([...helpful]).toEqual(["n0", "n1", "n2", "n4", "n5", "n6"]);
  });

  test("a long scale shows where the hand lands and where the thumb passes under", () => {
    const scale = "C4 1 | D4 2 | E4 3 | F4 1 | G4 2 | A4 3 | B4 4 | C5 5";
    const helpful = helpfulFingers(line(scale, 60));
    expect([...helpful].slice(0, 3)).toEqual(["n0", "n3", "n8"]);
  });

  test("a hand that stays in place for long gets a reminder", () => {
    const helpful = helpfulFingers(line("C4 1 | D4 2 | E4 3 | F4 4", 60));
    expect([...helpful].slice(0, 3)).toEqual(["n0", "n12", "n24"]);
  });

  test("a repeat does not print anything twice", () => {
    expect(helpfulFingers(line("C4 1 | D4 2", 4, 2)).size).toBe(0);
  });

  test("printed fingers are kept and never doubled", () => {
    const { musicxml, score } = odeToJoy();
    const auto: Score = {
      ...score,
      notes: score.notes.map((note) => ({ ...note, fingerSource: "auto" })),
    };
    const count = (xml: string) => xml.match(/<fingering\b/g)?.length ?? 0;
    expect(count(withFingering(musicxml, auto))).toBe(count(musicxml));
    expect(count(withoutFingering(musicxml))).toBe(0);
  });

  test("they go inside existing notations, before lyrics, below for the left hand", () => {
    const score = line("C4 1 | D4 2", 1);
    score.notes[1].hand = "left";
    const xml = withFingering(
      `<note id="n0"><duration>1</duration><notations><tied type="start"/></notations></note>` +
        `<note id="n1"><duration>1</duration><lyric><text>la</text></lyric></note>`,
      score,
    );
    expect(xml).toContain(
      `<tied type="start"/><technical><fingering placement="above">1</fingering></technical></notations>`,
    );
    expect(xml).toContain(
      `<fingering placement="below">2</fingering></technical></notations><lyric>`,
    );
  });

  test("notes without an entry in the score are left alone", () => {
    const score = line("C4 1", 1);
    expect(withFingering(xmlOf(score) + `<note id="rest"><rest/></note>`, score)).toContain(
      `<note id="rest"><rest/></note>`,
    );
  });
});

test("written times follow voices, chords, grace notes and a change of divisions", () => {
  const times = writtenTimes(
    `<measure number="1"><attributes><divisions>2</divisions></attributes>` +
      `<note id="a"><duration>3</duration></note><note id="b"><grace/></note><note id="c"><duration>1</duration></note>` +
      `<note id="d"><chord/><duration>1</duration></note><backup><duration>4</duration></backup>` +
      `<forward><duration>2</duration></forward><note id="e"><rest/><duration>2</duration></note></measure>` +
      `<measure number="2"><attributes><divisions>4</divisions></attributes><note id="f"><rest measure="yes"/><duration>8</duration></note>` +
      `<backup><duration>8</duration></backup><note id="g"><duration>2</duration></note><note id="h"><duration>6</duration></note></measure>`,
  );
  expect(Object.fromEntries(times)).toEqual({ a: 0, c: 1.5, d: 1.5, e: 1, g: 0, h: 0.5 });
});

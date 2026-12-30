// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vite-plus/test";
import { importFile } from "@/lib/import";
import { midiToMusicXml } from "@/lib/import/midi";
import { ImportError } from "@/lib/score/types";
import { inspect, midiFile, sounding, type FileOptions, type Played } from "./midi-file-tools";

const RIGHT = 1;
const LEFT = 2;

/** Notes one after another: "60:1 62:0.5 r:0.5", lengths in quarters. "+" joins a chord. */
function line(text: string, staff: number, start = 0): Played[] {
  let at = start;
  return text.split(/[\s|]+/).flatMap((token) => {
    const [pitches, lengthText] = token.split(":");
    const [top, bottom = "1"] = lengthText.split("/");
    const length = Number(top) / Number(bottom);
    const notes = pitches === "r" ? [] : pitches.split("+");
    const chord = notes.map((midi) => ({ start: at, length, midi: Number(midi), staff }));
    at += length;
    return chord;
  });
}

const inOrder = (notes: Played[]) =>
  [...notes].sort((a, b) => a.start - b.start || a.midi - b.midi);
/** Written positions are whole 24ths, so thirds compare safely after rounding. */
const rounded = (notes: Played[]) =>
  inOrder(notes).map((n) => ({
    ...n,
    start: Math.round(n.start * 24) / 24,
    length: Math.round(n.length * 24) / 24,
  }));

function convert(options: FileOptions) {
  const { musicxml, warnings } = midiToMusicXml(midiFile(options), "piece.mid");
  const { notes, problems, doc } = inspect(musicxml);
  expect(problems).toEqual([]);
  return {
    doc,
    musicxml,
    written: notes,
    played: rounded(sounding(notes)),
    codes: warnings.map((warning) => warning.code),
    text: (selector: string) => [...doc.querySelectorAll(selector)].map((el) => el.textContent),
  };
}

/** A starter piece as heard, to use as realistic music. */
const starter = (id: string) =>
  sounding(inspect(readFileSync(`public/starters/${id}.musicxml`, "utf8")).notes);

describe("files exported from notation software", () => {
  const right = line(
    "72:1.5 71:0.5 69:1/3 71:1/3 72:1/3 74:0.75 76:0.25 | 77:0.5 76:1 74:0.5 72:2.5 | r:0.5 67:1/4 69:1/4 71:1/4 72:1/4 74:1/4 76:1/4 77:1",
    RIGHT,
  );
  const left = line("48:2 55:2 | 53:1 57:1 48+52+55:2 | 43:4", LEFT);

  test("keeps every position and length, triplets and ties over the barline included", () => {
    const result = convert({
      bpm: 96,
      time: [4, 4],
      tracks: [
        { name: "Left hand", notes: left },
        { name: "Right hand", notes: right },
      ],
    });
    expect(result.played).toEqual(rounded([...right, ...left]));
    expect(result.codes).toEqual([]);
    expect(result.text("time beats")).toEqual(["4"]);
    expect(result.doc.querySelector("sound")?.getAttribute("tempo")).toBe("96");
  });

  test("restores lengths that the exporter cut slightly short", () => {
    const short = (notes: Played[]) => notes.map((n) => ({ ...n, length: n.length * 0.95 }));
    const result = convert({
      bpm: 96,
      tracks: [{ notes: short(right) }, { notes: short(left) }],
    });
    expect(result.played).toEqual(rounded([...right, ...left]));
  });

  test("writes a dotted melody over triplets as two voices", () => {
    // Moonlight Sonata, bar 5: the last triplet meets a dotted eighth and a sixteenth.
    const melody = line("r:3 68:0.75 68:0.25 | 68:3 68:0.75 68:0.25", RIGHT);
    const triplets = line(Array(8).fill("56:1/3 61:1/3 64:1/3").join(" "), RIGHT);
    const bass = line("37+49:4 | 36+48:4", LEFT);
    const result = convert({
      bpm: 54,
      tracks: [
        { name: "RH", notes: [...melody, ...triplets] },
        { name: "LH", notes: bass },
      ],
    });
    expect(result.played).toEqual(rounded([...melody, ...triplets, ...bass]));
    const voiceOf = (midi: number) =>
      new Set(result.written.filter((n) => n.midi === midi && n.bar === 1).map((n) => n.voice));
    expect(voiceOf(68)).toEqual(new Set(["1"]));
    expect(voiceOf(56)).toEqual(new Set(["2"]));
  });

  test("makes an upbeat bar from a short first time signature", () => {
    const tune = line("67:1 | 72:2 74:1 | 76:3", RIGHT);
    const bass = line("r:1 | 48:3 | 48:3", LEFT);

    const bytes = midiFile({
      bpm: 100,
      time: [1, 4],
      changes: [{ at: 1, time: [3, 4] }],
      tracks: [{ notes: tune }, { notes: bass }],
    });
    const { musicxml } = midiToMusicXml(bytes, "waltz.mid");
    const { problems, doc } = inspect(musicxml);
    expect(problems).toEqual([]);
    const bars = [...doc.querySelectorAll("measure")];
    expect(bars.map((bar) => bar.getAttribute("number"))).toEqual(["0", "1", "2"]);
    expect(bars[0].getAttribute("implicit")).toBe("yes");
    expect([...doc.querySelectorAll("time")].map((time) => time.textContent)).toEqual(["34"]);
  });

  test("6/8 is written in dotted quarters without triplets", () => {
    const jig = line("67:0.5 69:0.5 71:0.5 72:1 71:0.5 | 69:1.5 67:1.5", RIGHT);
    const bass = line("43:1.5 48:1.5 | 50:1.5 43:1.5", LEFT);
    const result = convert({ bpm: 120, time: [6, 8], tracks: [{ notes: jig }, { notes: bass }] });
    expect(result.played).toEqual(rounded([...jig, ...bass]));
    expect(result.doc.querySelector("time-modification")).toBeNull();
    expect(result.text("beam").slice(0, 3)).toEqual(["begin", "continue", "end"]);
    expect(result.text("per-minute")).toEqual(["80"]);
  });

  test("writes a crushed note as a grace note, not as a rhythm of its own", () => {
    const tune = line("72:1 74:0.95 75:0.05 76:2", RIGHT);
    const bass = line("48:4", LEFT);
    const { doc, played } = convert({ bpm: 80, tracks: [{ notes: tune }, { notes: bass }] });
    const graces = [...doc.querySelectorAll("grace")].map((el) => el.parentElement!);
    expect(graces.map((el) => el.querySelector("step")?.textContent)).toEqual(["D"]);
    expect(played.filter((n) => n.staff === RIGHT && n.midi !== 75)).toEqual(
      rounded(line("72:1 74:1 76:2", RIGHT)),
    );
  });

  test("says so when the file gives no tempo", () => {
    expect(convert({ tracks: [{ notes: right }, { notes: left }] }).codes).toEqual([
      "tempo-assumed",
    ]);
  });
});

describe("hands", () => {
  const high = line("72:1 74:1 76:1 77:1 79:4", RIGHT);
  const low = line("48:2 43:2 48:4", LEFT);

  test("go by pitch, not by the order of the tracks", () => {
    const result = convert({ bpm: 90, tracks: [{ notes: low }, { notes: high }] });
    expect(result.played).toEqual(rounded([...high, ...low]));
    expect(result.codes).toEqual([]);
  });

  test("go by the track name even when the hands cross", () => {
    const crossing = line("48:1 50:1 52:1 53:1", RIGHT);
    const above = line("72:4", LEFT);
    const result = convert({
      bpm: 90,
      tracks: [
        { name: "Piano (left)", notes: above },
        { name: "Piano (right)", notes: crossing },
      ],
    });
    expect(result.played).toEqual(rounded([...crossing, ...above]));
  });

  test.each([
    ["canon-in-d", 1],
    ["ode-to-joy", 0.97],
    ["minuet-in-g", 0.95],
    ["fur-elise", 0.95],
    ["prelude-in-c", 0.92],
    ["off-beat-study", 0.9],
    ["moonlight-sonata", 1],
  ])("are split sensibly when %s comes as one track", (id, share) => {
    const music = starter(id);
    const { played, codes } = convert({ bpm: 80, tracks: [{ notes: music }] });
    const hands = new Map(played.map((n) => [`${n.start}:${n.midi}`, n.staff]));
    const right = rounded(music).filter((n) => hands.get(`${n.start}:${n.midi}`) === n.staff);
    expect(right.length / music.length).toBeGreaterThanOrEqual(share);
    expect(codes).toContain("hands-guessed");
  });

  test("no hand has to stretch past a tenth", () => {
    const chords = line("36+48+64+67+72:2 41+53+65+69+77:2 43+55+67+71+79:4", RIGHT);
    const { played } = convert({ bpm: 80, tracks: [{ notes: chords }] });
    for (const start of [0, 2, 4])
      for (const staff of [RIGHT, LEFT]) {
        const pitches = played.filter((n) => n.start === start && n.staff === staff);
        const midis = pitches.map((n) => n.midi);
        expect(Math.max(...midis) - Math.min(...midis)).toBeLessThanOrEqual(16);
      }
  });
});

describe("keys and spelling", () => {
  const spelling = (result: ReturnType<typeof convert>, midi: number) => {
    const note = [...result.doc.querySelectorAll("note")].find((el) => {
      const step = el.querySelector("step")?.textContent;
      if (!step) return false;
      const natural = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[step]!;
      const alter = Number(el.querySelector("alter")?.textContent ?? 0);
      const octave = Number(el.querySelector("octave")?.textContent);
      return (octave + 1) * 12 + natural + alter === midi;
    });
    const alter = note?.querySelector("alter")?.textContent;
    return `${note?.querySelector("step")?.textContent}${alter ? { "1": "#", "-1": "b" }[alter] : ""}`;
  };

  test("finds a missing key and leaves the signature's sharps unmarked", () => {
    const scale = line("64:1 66:1 68:1 69:1 71:1 73:1 75:1 76:1 | 76:2 71:2 64:4", RIGHT);
    const bass = line("52:4 47:4 | 52+56+59:4 52:4", LEFT);
    const result = convert({ bpm: 90, tracks: [{ notes: scale }, { notes: bass }] });
    expect(result.text("fifths")).toEqual(["4"]);
    expect(result.doc.querySelector("accidental")).toBeNull();
  });

  test("flat keys use flats", () => {
    const scale = line("63:1 65:1 67:1 68:1 70:1 72:1 74:1 75:1 | 75:2 70:2 63:4", RIGHT);
    const bass = line("51:4 46:4 | 51+55+58:4 51:4", LEFT);
    const result = convert({ bpm: 90, tracks: [{ notes: scale }, { notes: bass }] });
    expect(result.text("fifths")).toEqual(["-3"]);
    expect(spelling(result, 68)).toBe("Ab");
  });

  test("A minor gets D sharp and G sharp as leading notes, and naturals to cancel them", () => {
    const result = convert({ bpm: 60, tracks: [{ notes: starter("fur-elise") }] });
    expect(result.text("fifths")).toEqual(["0"]);
    expect(spelling(result, 75)).toBe("D#");
    expect(spelling(result, 56)).toBe("G#");
    expect(result.text("accidental")).toContain("natural");
  });

  test("a C major signature nobody chose gives way to the real key", () => {
    const scale = line("64:1 66:1 68:1 69:1 71:1 73:1 75:1 76:1 | 76:2 71:2 64:4", RIGHT);
    const result = convert({ bpm: 90, key: "C", tracks: [{ notes: scale }] });
    expect(result.text("fifths")).toEqual(["4"]);
  });
});

describe("what goes into the piece", () => {
  const tune = line("72:1 74:1 76:1 77:1", RIGHT);
  const bass = line("48:4", LEFT);

  test("drums are left out", () => {
    const drums = line("36:1 38:1 36:1 38:1", LEFT);
    const result = convert({
      bpm: 90,
      tracks: [{ notes: tune }, { notes: bass }, { notes: drums, channel: 9 }],
    });
    expect(result.played).toEqual(rounded([...tune, ...bass]));
  });

  test("a band file keeps only its piano", () => {
    const strings = line("60+64+67:4", RIGHT);
    const result = convert({
      bpm: 90,
      tracks: [
        { notes: strings, program: 48 },
        { notes: tune },
        { notes: bass },
        { notes: line("36:4", LEFT), program: 33 },
      ],
    });
    expect(result.played).toEqual(rounded([...tune, ...bass]));
    expect(result.codes).toEqual(["extra-parts"]);
  });

  test("silence before the first note is dropped", () => {
    const late = (notes: Played[]) => notes.map((n) => ({ ...n, start: n.start + 8 }));
    const result = convert({ bpm: 90, tracks: [{ notes: late(tune) }, { notes: late(bass) }] });
    expect(result.played).toEqual(rounded([...tune, ...bass]));
  });

  test("loudness is kept as a percentage of forte", () => {
    const { doc } = convert({ bpm: 90, tracks: [{ notes: tune }, { notes: bass }] });
    // Velocity 76 of 127, against 90 for forte.
    expect(Number(doc.querySelector("note[dynamics]")?.getAttribute("dynamics"))).toBeCloseTo(
      84.44,
      1,
    );
  });

  test("a left hand that climbs for a while changes to the treble clef and back", () => {
    const low = line(Array(4).fill("41:1 48:1 45:1 48:1").join(" "), LEFT);
    const climb = line(Array(6).fill("67:1 72:1 71:1 72:1").join(" "), LEFT, 16);
    const back = line(Array(4).fill("41:1 48:1 45:1 48:1").join(" "), LEFT, 40);
    const top = line(Array(14).fill("84:4").join(" "), RIGHT);
    const { doc } = convert({
      bpm: 90,
      tracks: [
        { name: "right", notes: top },
        { name: "left", notes: [...low, ...climb, ...back] },
      ],
    });
    const signs = [...doc.querySelectorAll('clef[number="2"] sign')].map((el) => el.textContent);
    expect(signs).toEqual(["F", "G", "F"]);
  });
});

describe("files that cannot be used", () => {
  const read = (bytes: Uint8Array) => () =>
    midiToMusicXml(new Uint8Array(bytes).buffer, "broken.mid");

  test("are refused with a sentence for the learner", () => {
    expect(read(new Uint8Array())).toThrow(ImportError);
    expect(read(new TextEncoder().encode("this is not a MIDI file at all"))).toThrow(ImportError);
    const onlyDrums = midiFile({ tracks: [{ notes: line("36:1", LEFT), channel: 9 }] });
    expect(read(new Uint8Array(onlyDrums))).toThrow("no piano notes");
  });

  test("a file cut off in the middle still gives the notes it has", () => {
    const whole = new Uint8Array(midiFile({ bpm: 80, tracks: [{ notes: starter("canon-in-d") }] }));
    const { musicxml } = read(whole.slice(0, whole.length / 2))();
    const { notes, problems } = inspect(musicxml);
    expect(problems).toEqual([]);
    expect(notes.length).toBeGreaterThan(20);
  });
});

test("the whole import gives a playable score with both hands", async () => {
  const bytes = midiFile({
    bpm: 104,
    time: [3, 4],
    tracks: [{ notes: starter("minuet-in-g") }],
  });
  const piece = await importFile("Minuet.mid", bytes);
  expect(piece.source.kind).toBe("midi");
  expect(piece.score.title).toBe("Minuet");
  expect(piece.score.warnings.map((warning) => warning.code)).toEqual(["hands-guessed"]);
  expect(piece.score.notes).toHaveLength(starter("minuet-in-g").length);
  expect(piece.score.timeSignatures).toEqual([{ onset: 0, beats: 3, beatType: 4 }]);
  expect(piece.score.tempos[0].bpm).toBeCloseTo(104, 1);
});

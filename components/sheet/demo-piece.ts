import type { Hand, PerformedMeasure, Score, ScoreNote } from "@/lib/score/types";

/**
 * A made-up study for tests and /dev/sheet with everything that is awkward to follow on paper:
 * repeats with first and second endings, ties across bars, rests, two voices in one hand,
 * accidentals, sixteenths, slurs and a key change. Written like this, one string per voice:
 *   "C#4+E4:1"  chord for one beat   "r:2"  rest   "G4:4~"  tied to the next G4
 *   "(D4:1"     slur starts          "E4:1)" slur ends
 */
interface Bar {
  right: string[];
  left: string[];
  repeatStart?: boolean;
  repeatEnd?: boolean;
  ending?: 1 | 2;
  fifths?: number;
  dynamic?: "p" | "mf" | "f";
}

const DIVISIONS = 12;
const TYPES: [number, string, number][] = [
  [4, "whole", 0],
  [3, "half", 1],
  [2, "half", 0],
  [1.5, "quarter", 1],
  [1, "quarter", 0],
  [0.75, "eighth", 1],
  [0.5, "eighth", 0],
  [0.25, "16th", 0],
];
const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

const PHRASE: Bar[] = [
  {
    right: ["(E5:1.5 D5:0.5 C5:1 G4:1)"],
    left: ["C3:0.5 G3:0.5 E4:0.5 G3:0.5 C3:0.5 G3:0.5 E4:0.5 G3:0.5"],
    repeatStart: true,
    dynamic: "p",
  },
  {
    right: ["(A4:0.5 B4:0.5 C5:0.5 D5:0.5 E5:2)"],
    left: ["A2:0.5 E3:0.5 C4:0.5 E3:0.5 A2:0.5 E3:0.5 C4:0.5 E3:0.5"],
  },
  {
    right: ["F5:1.5 E5:0.5 D5:1 r:1"],
    left: ["D3:0.5 A3:0.5 F4:0.5 A3:0.5 F2+F3:2"],
  },
  { right: ["G4+B4:3 r:0.5 G4:0.5"], left: ["G2:0.5 D3:0.5 B3:0.5 D3:0.5 G2:2"] },
  {
    right: ["C5:0.25 D5:0.25 E5:0.25 F5:0.25 G5:1 A5:0.5 G5:0.5 F#5:0.5 G5:0.5"],
    left: ["E3+C4:2 E3+Bb3:2"],
    dynamic: "mf",
  },
  { right: ["A5:4~", "F5:1 E5:1 D5:1 C5:1"], left: ["F3+A3:2 F3+Ab3:2"] },
  { right: ["A5:1 G5:1 E5:1 C5:1"], left: ["G2:1 C4+E4:1 G2:1 C4+E4:1"] },
  { right: ["D5+F5:2 B4+D5:2"], left: ["G2:4"], ending: 1, repeatEnd: true },
  { right: ["C5+E5:3 r:1"], left: ["C3:1 G3:1 C2+C3:2"], ending: 2 },
  { right: ["r:1 C#5:1 E5:1 A5:1"], left: ["A2+E3:4"], fifths: 2, dynamic: "f" },
  { right: ["B5:0.75 A5:0.25 G5:0.5 F#5:0.5 E5:1 D5:1"], left: ["G2:1 B3+D4:1 A2:1 C#4+G4:1"] },
  { right: ["D5+F#5+A5+D6:4"], left: ["D2+D3:2 D2:2"], fifths: 0 },
];

/** Beams join flagged notes that share a beat. */
function beamOf(tokens: string[], index: number, at: number) {
  const flags = (i: number, start: number) => {
    const beats = Number(/:([\d.]+)/.exec(tokens[i] ?? "")?.[1] ?? 9);
    const joins = beats < 1 && !tokens[i].startsWith("r") && Math.floor(start) === Math.floor(at);
    return { beats, count: joins ? (beats < 0.5 ? 2 : 1) : 0 };
  };
  const own = flags(index, at);
  const before = index ? flags(index - 1, at - flags(index - 1, 0).beats).count : 0;
  const after = flags(index + 1, at + own.beats).count;
  return Array.from({ length: own.count }, (_, i) => {
    const [joinsBefore, joinsAfter] = [before > i, after > i];
    if (!joinsBefore && !joinsAfter)
      return i && before + after
        ? `<beam number="${i + 1}">${before ? "backward" : "forward"} hook</beam>`
        : "";
    return `<beam number="${i + 1}">${joinsBefore ? (joinsAfter ? "continue" : "end") : "begin"}</beam>`;
  }).join("");
}

const SHARPS = ["F", "C", "G", "D", "A", "E", "B"];
const ACCIDENTAL: Record<string, string> = { "#": "sharp", b: "flat", "": "natural" };

function build(title: string, bars: Bar[]): { score: Score; musicxml: string } {
  let serial = 0;
  let fifths = 0;
  const written = bars.map((bar) => {
    fifths = bar.fifths ?? fifths;
    const signs = new Map(SHARPS.slice(0, fifths).map((step) => [step, "#"]));
    const notes: Omit<ScoreNote, "id" | "measure">[] = [];
    const voices = [
      ...bar.right.map((text, i) => ({ text, hand: "right" as Hand, voice: i + 1 })),
      ...bar.left.map((text, i) => ({ text, hand: "left" as Hand, voice: i + 5 })),
    ].map(({ text, hand, voice }) => {
      const staff = hand === "right" ? 1 : 2;
      let at = 0;
      const shown = new Map<string, string>();
      return text
        .split(" ")
        .map((token, index, tokens) => {
          const [, open, pitches, length, tie, close] = /^(\(?)(.+?):([\d.]+)(~?)(\)?)$/.exec(
            token,
          )!;
          const beats = Number(length);
          const beam = beamOf(tokens, index, at);
          const [, type, dots] = TYPES.find(([value]) => value === beats)!;
          const xml = pitches.split("+").map((name, i) => {
            const id = `n${++serial}`;
            const tail = `<voice>${voice}</voice><type>${type}</type>${"<dot/>".repeat(dots)}`;
            const duration = `<duration>${beats * DIVISIONS}</duration>`;
            if (name === "r")
              return `<note id="${id}"><rest/>${duration}${tail}<staff>${staff}</staff></note>`;
            const [, step, sign, octave] = /^([A-G])([#b]?)(\d)$/.exec(name)!;
            const accidental =
              sign === (shown.get(step + octave) ?? signs.get(step) ?? "")
                ? ""
                : `<accidental>${ACCIDENTAL[sign]}</accidental>`;
            shown.set(step + octave, sign);
            const alter = sign === "#" ? 1 : sign === "b" ? -1 : 0;
            notes.push({
              sourceId: id,
              tiedIds: tie ? ["next"] : [],
              midi: (Number(octave) + 1) * 12 + STEPS[step] + alter,
              name,
              onset: at,
              duration: beats,
              hand,
              velocity: 0.7,
            });
            const notations =
              (tie ? `<tied type="start"/>` : "") +
              (open && !i ? `<slur type="start" number="1"/>` : "") +
              (close && !i ? `<slur type="stop" number="1"/>` : "");
            return (
              `<note id="${id}">${i ? "<chord/>" : ""}<pitch><step>${step}</step>` +
              `${alter ? `<alter>${alter}</alter>` : ""}<octave>${octave}</octave></pitch>${duration}` +
              `${tie ? `<tie type="start"/>` : ""}${tail}${accidental}<staff>${staff}</staff>${i ? "" : beam}` +
              `${notations ? `<notations>${notations}</notations>` : ""}</note>`
            );
          });
          at += beats;
          return xml.join("");
        })
        .join("");
    });
    return { notes, xml: voices.join(`<backup><duration>${4 * DIVISIONS}</duration></backup>`) };
  });

  // Close every tie: the next note of that pitch becomes part of the one before it.
  let musicxml = written.map(({ xml }) => xml);
  written.forEach(({ notes }, index) => {
    for (const note of notes) {
      if (note.tiedIds[0] !== "next") continue;
      const next = written[index + 1].notes.find((other) => other.midi === note.midi)!;
      note.tiedIds = [next.sourceId];
      note.duration += next.duration;
      written[index + 1].notes.splice(written[index + 1].notes.indexOf(next), 1);
      musicxml = musicxml.map((xml) =>
        xml.replace(
          new RegExp(`(<note id="${next.sourceId}">.*?</duration>)(.*?)</note>`),
          (_, a, b) =>
            `${a}<tie type="stop"/>${b}<notations><tied type="stop"/></notations></note>`,
        ),
      );
    }
  });

  const measures: PerformedMeasure[] = [];
  const passes = new Map<number, number>();
  const perform = (sourceIndex: number) => {
    const pass = (passes.get(sourceIndex) ?? 0) + 1;
    passes.set(sourceIndex, pass);
    measures.push({
      index: measures.length,
      sourceIndex,
      sourceId: `m${sourceIndex + 1}`,
      number: String(sourceIndex + 1),
      onset: measures.length * 4,
      length: 4,
      pass,
      sectionStart: bars[sourceIndex].repeatStart || bars[sourceIndex].fifths !== undefined,
    });
  };
  let from = 0;
  bars.forEach((bar, index) => {
    if (bar.repeatStart) from = index;
    perform(index);
    if (bar.repeatEnd) for (let i = from; i < index; i++) perform(i);
  });

  const parts = bars.map((bar, index) => {
    const fifths = bar.fifths ?? (index ? undefined : 0);
    const key = fifths === undefined ? "" : `<key><fifths>${fifths}</fifths></key>`;
    const attributes = index
      ? key && `<attributes>${key}</attributes>`
      : `<attributes><divisions>${DIVISIONS}</divisions>${key}<time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves>` +
        `<clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>` +
        `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>80</per-minute></metronome></direction-type><staff>1</staff></direction>`;
    const dynamic = bar.dynamic
      ? `<direction placement="below"><direction-type><dynamics><${bar.dynamic}/></dynamics></direction-type><staff>1</staff></direction>`
      : "";
    const ending = (type: string) =>
      bar.ending ? `<ending number="${bar.ending}" type="${type}">${bar.ending}.</ending>` : "";
    const start =
      bar.repeatStart || bar.ending
        ? `<barline location="left">${bar.repeatStart ? "<bar-style>heavy-light</bar-style>" : ""}${ending("start")}${bar.repeatStart ? `<repeat direction="forward"/>` : ""}</barline>`
        : "";
    const end =
      bar.repeatEnd || bar.ending
        ? `<barline location="right">${bar.repeatEnd ? "<bar-style>light-heavy</bar-style>" : ""}${ending(bar.repeatEnd ? "stop" : "discontinue")}${bar.repeatEnd ? `<repeat direction="backward"/>` : ""}</barline>`
        : "";
    return `<measure number="${index + 1}" id="m${index + 1}">${start}${attributes}${dynamic}${musicxml[index]}${end}</measure>`;
  });

  const notes = measures.flatMap((measure) =>
    written[measure.sourceIndex].notes.map((note) => ({
      ...note,
      id: `${note.sourceId}@${measure.pass}`,
      onset: measure.onset + note.onset,
      measure: measure.index,
    })),
  );
  notes.sort((a, b) => a.onset - b.onset || a.midi - b.midi);

  return {
    musicxml:
      `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><work><work-title>${title}</work-title></work>` +
      `<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">${parts.join("")}</part></score-partwise>`,
    score: {
      version: 1,
      title,
      composer: "",
      notes,
      measures,
      tempos: [{ onset: 0, bpm: 80 }],
      timeSignatures: [{ onset: 0, beats: 4, beatType: 4 }],
      keySignatures: [{ onset: 0, fifths: 0 }],
      length: measures.length * 4,
      warnings: [],
    },
  };
}

export const demoStudy = () => build("Study with repeats", PHRASE);

/** The same study over and over, `bars` written bars long. */
export const longStudy = (bars = 204) =>
  build(
    "Long study",
    Array.from({ length: bars }, (_, i) => ({
      ...PHRASE[i % PHRASE.length],
      dynamic: i < PHRASE.length ? PHRASE[i].dynamic : undefined,
    })),
  );

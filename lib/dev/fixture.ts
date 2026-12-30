import type { Finger, Hand, Score, ScoreNote } from "@/lib/score/types";

/**
 * A small two-hand piece with matching MusicXML and Score, for tests and /dev pages that must not
 * depend on the importer. Eight bars of "Ode to Joy": quarter-note melody, half-note left hand.
 */
const RIGHT =
  "E4 E4 F4 G4|G4 F4 E4 D4|C4 C4 D4 E4|E4. D4_ D4=|E4 E4 F4 G4|G4 F4 E4 D4|C4 C4 D4 E4|D4. C4_ C4=";
const LEFT =
  "C3+G3 C3+G3|B2+G3 B2+G3|C3+G3 C3+G3|G2+G3 G2+G3|C3+G3 C3+G3|B2+G3 B2+G3|C3+G3 C3+G3|G2+F3 C3+E3";
const RIGHT_FINGER: Record<string, Finger> = { C4: 1, D4: 2, E4: 3, F4: 4, G4: 5 };
const LEFT_FINGER: Record<string, Finger> = { G2: 5, B2: 5, C3: 4, E3: 2, F3: 1, G3: 1 };
const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

const midiOf = (name: string) => (Number(name[1]) + 1) * 12 + STEPS[name[0]];

function length(token: string, base: number) {
  if (token.endsWith(".")) return 1.5;
  if (token.endsWith("_")) return 0.5;
  if (token.endsWith("=")) return 2;
  return base;
}

const TYPE: Record<number, string> = { 0.5: "eighth", 1: "quarter", 1.5: "quarter", 2: "half" };

export function odeToJoy(): { score: Score; musicxml: string } {
  const notes: ScoreNote[] = [];
  const bars: string[] = [];
  const right = RIGHT.split("|");
  const left = LEFT.split("|");
  let serial = 0;

  const voice = (bar: number, text: string, hand: Hand) => {
    let at = bar * 4;
    let xml = "";
    for (const token of text.split(" ")) {
      const duration = length(token, hand === "right" ? 1 : 2);
      token
        .replace(/[._=]$/, "")
        .split("+")
        .forEach((name, i) => {
          const id = `n${++serial}`;
          const finger = (hand === "right" ? RIGHT_FINGER : LEFT_FINGER)[name];
          notes.push({
            id: `${id}@1`,
            sourceId: id,
            tiedIds: [],
            midi: midiOf(name),
            name,
            onset: at,
            duration,
            hand,
            finger,
            fingerSource: "score",
            velocity: 0.7,
            measure: bar,
          });
          xml +=
            `<note id="${id}">${i ? "<chord/>" : ""}<pitch><step>${name[0]}</step><octave>${name[1]}</octave></pitch>` +
            `<duration>${duration * 2}</duration><voice>${hand === "right" ? 1 : 5}</voice><type>${TYPE[duration]}</type>` +
            `${duration === 1.5 ? "<dot/>" : ""}<staff>${hand === "right" ? 1 : 2}</staff>` +
            `<notations><technical><fingering>${finger}</fingering></technical></notations></note>`;
        });
      at += duration;
    }
    return xml;
  };

  right.forEach((text, bar) => {
    const attributes = bar
      ? ""
      : `<attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes><direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>96</per-minute></metronome></direction-type><staff>1</staff><sound tempo="96"/></direction>`;
    bars.push(
      `<measure number="${bar + 1}" id="m${bar + 1}">${attributes}${voice(bar, text, "right")}<backup><duration>8</duration></backup>${voice(bar, left[bar], "left")}</measure>`,
    );
  });
  notes.sort((a, b) => a.onset - b.onset || a.midi - b.midi);

  return {
    musicxml:
      `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><work><work-title>Ode to Joy</work-title></work>` +
      `<identification><creator type="composer">Ludwig van Beethoven</creator></identification>` +
      `<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">${bars.join("")}</part></score-partwise>`,
    score: {
      version: 1,
      title: "Ode to Joy",
      composer: "Ludwig van Beethoven",
      notes,
      measures: right.map((_, index) => ({
        index,
        sourceIndex: index,
        sourceId: `m${index + 1}`,
        number: String(index + 1),
        onset: index * 4,
        length: 4,
        pass: 1,
        sectionStart: index === 0,
      })),
      tempos: [{ onset: 0, bpm: 96 }],
      timeSignatures: [{ onset: 0, beats: 4, beatType: 4 }],
      keySignatures: [{ onset: 0, fifths: 0 }],
      length: right.length * 4,
      warnings: [],
    },
  };
}

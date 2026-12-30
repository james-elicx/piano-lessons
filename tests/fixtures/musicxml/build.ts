/** Small builders for MusicXML in the shape real programs export it. */

export interface NoteOptions {
  type?: string;
  dots?: number;
  /** [actual, normal], for example [3, 2] for a triplet. */
  tuplet?: [number, number];
  voice?: number;
  staff?: number;
  chord?: boolean;
  grace?: boolean;
  cue?: boolean;
  tie?: "start" | "stop" | "both";
  fingers?: (number | string)[];
  attributes?: string;
}

const pitch = (name: string) => {
  const [, step, sign, octave] = name.match(/^([A-G])(#*|b*)(\d)$/)!;
  const alter = sign.startsWith("b") ? -sign.length : sign.length;
  return `<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ""}<octave>${octave}</octave></pitch>`;
};

export function note(name: string, duration: number, options: NoteOptions = {}): string {
  const { type, dots = 0, tuplet, voice = 1, staff, tie, fingers = [] } = options;
  const ties = tie === "both" ? ["stop", "start"] : tie ? [tie] : [];
  const notations =
    ties.map((t) => `<tied type="${t}"/>`).join("") +
    (fingers.length
      ? `<technical>${fingers.map((f) => `<fingering>${f}</fingering>`).join("")}</technical>`
      : "");
  return (
    `<note${options.attributes ? ` ${options.attributes}` : ""}>` +
    (options.grace ? `<grace slash="yes"/>` : "") +
    (options.cue ? "<cue/>" : "") +
    (options.chord ? "<chord/>" : "") +
    (name === "R" ? "<rest/>" : pitch(name)) +
    (options.grace ? "" : `<duration>${duration}</duration>`) +
    ties.map((t) => `<tie type="${t}"/>`).join("") +
    `<voice>${voice}</voice>` +
    (type ? `<type>${type}</type>` : "") +
    "<dot/>".repeat(dots) +
    (tuplet
      ? `<time-modification><actual-notes>${tuplet[0]}</actual-notes><normal-notes>${tuplet[1]}</normal-notes></time-modification>`
      : "") +
    (staff ? `<staff>${staff}</staff>` : "") +
    (notations ? `<notations>${notations}</notations>` : "") +
    "</note>"
  );
}

const TYPES: Record<number, [string, number]> = {
  0.25: ["16th", 0],
  0.5: ["eighth", 0],
  0.75: ["eighth", 1],
  1: ["quarter", 0],
  1.5: ["quarter", 1],
  2: ["half", 0],
  3: ["half", 1],
  4: ["whole", 0],
};

/**
 * A line of music at 4 divisions per quarter: "C4 E4+G4:2 R:1". Lengths are in quarters, 1 when
 * left out. A "~" after the length ties the chord to the next one with the same notes.
 */
export function line(text: string, options: NoteOptions = {}): string {
  let tied = false;
  return text
    .split(/\s+/)
    .map((token) => {
      const [names, length = "1"] = token.split(":");
      const quarters = Number.parseFloat(length);
      const next = length.endsWith("~");
      const tie = tied && next ? "both" : tied ? "stop" : next ? "start" : undefined;
      tied = next;
      const [type, dots] = TYPES[quarters];
      return names
        .split("+")
        .map((name, i) => note(name, quarters * 4, { type, dots, tie, ...options, chord: i > 0 }))
        .join("");
    })
    .join("");
}

export const backup = (duration: number) => `<backup><duration>${duration}</duration></backup>`;
export const forward = (duration: number) => `<forward><duration>${duration}</duration></forward>`;

export interface AttributeOptions {
  divisions?: number;
  fifths?: number;
  time?: string;
  staves?: number;
  clefs?: string[];
  /** More elements at the end, such as <transpose>. */
  extra?: string;
}

export function attributes({
  divisions = 4,
  fifths = 0,
  time = "4/4",
  staves = 1,
  clefs = staves === 2 ? ["G", "F"] : ["G"],
  extra = "",
}: AttributeOptions = {}): string {
  const [beats, beatType] = time.split("/");
  return (
    `<attributes><divisions>${divisions}</divisions><key><fifths>${fifths}</fifths></key>` +
    `<time><beats>${beats}</beats><beat-type>${beatType}</beat-type></time>` +
    (staves > 1 ? `<staves>${staves}</staves>` : "") +
    clefs
      .map(
        (sign, i) =>
          `<clef number="${i + 1}"><sign>${sign}</sign><line>${sign === "F" ? 4 : 2}</line></clef>`,
      )
      .join("") +
    `${extra}</attributes>`
  );
}

export const words = (text: string, sound = "") =>
  `<direction placement="above"><direction-type><words>${text}</words></direction-type>${sound}</direction>`;
export const tempo = (bpm: number) =>
  `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${bpm}</per-minute></metronome></direction-type><sound tempo="${bpm}"/></direction>`;
export const sign = (name: "segno" | "coda") =>
  `<direction placement="above"><direction-type><${name}/></direction-type></direction>`;

export const repeatStart = `<barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>`;
export const repeatEnd = (times?: number) =>
  `<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"${times ? ` times="${times}"` : ""}/></barline>`;
export const endingStart = (number: string) =>
  `<barline location="left"><ending number="${number}" type="start">${number}.</ending></barline>`;
export const endingStop = (number: string, repeat = true) =>
  `<barline location="right">${repeat ? "<bar-style>light-heavy</bar-style>" : ""}<ending number="${number}" type="${repeat ? "stop" : "discontinue"}"/>${repeat ? `<repeat direction="backward"/>` : ""}</barline>`;

export interface PartOptions {
  name?: string;
  /** Contents of each bar. Prefix a bar with "!" to mark it implicit. */
  bars: string[];
}

export function score(parts: PartOptions[], header = ""): string {
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n` +
    `<score-partwise version="4.0">${header}<part-list>` +
    parts
      .map(
        ({ name = "Piano" }, i) =>
          `<score-part id="P${i + 1}"><part-name>${name}</part-name></score-part>`,
      )
      .join("") +
    "</part-list>" +
    parts
      .map(
        ({ bars }, i) =>
          `<part id="P${i + 1}">${bars
            .map((bar, n) =>
              bar.startsWith("!")
                ? `<measure number="${n}" implicit="yes">${bar.slice(1)}</measure>`
                : `<measure number="${n + 1}">${bar}</measure>`,
            )
            .join("")}</part>`,
      )
      .join("") +
    "</score-partwise>"
  );
}

/** One single-staff part whose bars are whole notes C4, D4, E4... so the order can be read off. */
export function lettered(marks: Record<number, [before: string, after: string]>, count: number) {
  const bars = Array.from({ length: count }, (_, i) => {
    const [before, after] = marks[i + 1] ?? ["", ""];
    const left = before.startsWith("<barline") ? before : "";
    return `${left}${i ? "" : attributes()}${left ? "" : before}${line(`${"CDEFGAB"[i % 7]}4:4`)}${after}`;
  });
  return score([{ bars }]);
}

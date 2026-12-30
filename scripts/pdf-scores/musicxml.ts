// Writes the bars down as MusicXML for one piano.
import { strToU8, zipSync } from "fflate";
import type { Bar, Clef, Event, Note } from "./bars.ts";

/** Ticks in a quarter note: thirds and 32nds both fit. */
const TICKS = 96;
const CLEF_LINES: Record<Clef, number> = { G: 2, F: 4, C: 3 };

export function toMusicXml(
  bars: readonly Bar[],
  {
    title,
    composer,
    staves,
    tempo,
  }: {
    title: string;
    composer: string;
    staves: number;
    /** Quarter notes a minute, when it is known as a number. */
    tempo?: number;
  },
): string {
  const lines: string[] = [];
  let number = isPickup(bars) ? 0 : 1;
  bars.forEach((bar, at) => {
    lines.push(`<measure number="${number}"${number ? "" : ' implicit="yes"'}>`);
    number++;
    if (bar.repeatStart || (bar.endingStart && !bars[at - 1]?.endingStop)) {
      const ending = bar.endingStart ? `<ending number="${bar.endingStart}" type="start"/>` : "";
      const repeat = bar.repeatStart ? '<repeat direction="forward"/>' : "";
      lines.push(
        `<barline location="left">${repeat ? "<bar-style>heavy-light</bar-style>" : ""}${ending}${repeat}</barline>`,
      );
    } else if (bar.endingStart)
      lines.push(
        `<barline location="left"><ending number="${bar.endingStart}" type="start"/></barline>`,
      );
    lines.push(attributes(bar, at === 0, staves));
    if (tempo && at === 0) lines.push(`<sound tempo="${tempo}"/>`);
    if (bar.segno) lines.push("<direction><direction-type><segno/></direction-type></direction>");
    if (bar.coda) lines.push("<direction><direction-type><coda/></direction-type></direction>");
    lines.push(...contents(bar));
    if (bar.repeatEnd || bar.endingStop || bar.finalLine) {
      const style = bar.repeatEnd || bar.finalLine ? "<bar-style>light-heavy</bar-style>" : "";
      const ending = bar.endingStop
        ? `<ending number="${bar.endingStop}" type="${bar.repeatEnd ? "stop" : "discontinue"}"/>`
        : "";
      const repeat = bar.repeatEnd ? '<repeat direction="backward"/>' : "";
      lines.push(`<barline location="right">${style}${ending}${repeat}</barline>`);
    }
    lines.push("</measure>");
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
<work><work-title>${escape(title)}</work-title></work>
<identification><creator type="composer">${escape(composer)}</creator></identification>
<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
<part id="P1">
${lines.filter(Boolean).join("\n")}
</part>
</score-partwise>
`;
}

/** The same, packed the way notation programs do. */
export const mxlOf = (xml: string) =>
  zipSync({
    "META-INF/container.xml": strToU8(
      '<?xml version="1.0"?><container><rootfiles><rootfile full-path="score.musicxml"/></rootfiles></container>',
    ),
    "score.musicxml": strToU8(xml),
  });

export const isPickup = (bars: readonly Bar[]) =>
  bars.length > 1 && bars[0].length < bars[1].length - 0.01;

function attributes(bar: Bar, first: boolean, staves: number): string {
  const parts: string[] = [];
  if (first) parts.push(`<divisions>${TICKS}</divisions>`);
  if (first || bar.fifths !== null) parts.push(`<key><fifths>${bar.fifths ?? 0}</fifths></key>`);
  if (bar.time)
    parts.push(
      `<time><beats>${bar.time.beats}</beats><beat-type>${bar.time.beatType}</beat-type></time>`,
    );
  if (first && staves > 1) parts.push(`<staves>${staves}</staves>`);
  bar.clefs.forEach((clef, i) => clef && parts.push(clefXml(clef, i, staves)));
  return parts.length ? `<attributes>${parts.join("")}</attributes>` : "";
}

const clefXml = (clef: Clef, staff: number, staves = 2) =>
  `<clef${staves > 1 ? ` number="${staff + 1}"` : ""}><sign>${clef}</sign><line>${CLEF_LINES[clef]}</line></clef>`;

function contents(bar: Bar): string[] {
  const lines: string[] = [];
  let now = 0;
  const moveTo = (tick: number) => {
    const by = tick - now;
    if (by < 0) lines.push(`<backup><duration>${-by}</duration></backup>`);
    if (by > 0) lines.push(`<forward><duration>${by}</duration></forward>`);
    now = tick;
  };
  for (const { text, onset } of bar.words) {
    moveTo(ticks(onset));
    lines.push(
      `<direction placement="above"><direction-type><words>${escape(text)}</words></direction-type></direction>`,
    );
  }
  const clefs = [...bar.clefChanges].sort((a, b) => a.onset - b.onset);
  const voices = [...new Set(bar.events.map(({ voice }) => voice))].sort((a, b) => a - b);
  for (const voice of voices) {
    const events = bar.events
      .filter((event) => event.voice === voice)
      .sort((a, b) => a.onset - b.onset);
    events.forEach((event, i) => {
      const start = ticks(event.onset);
      moveTo(start);
      while (clefs.length) {
        const at = clefs.findIndex(
          (change) => change.staff === event.staff && change.onset <= event.onset + 1e-6,
        );
        if (at < 0) break;
        const [change] = clefs.splice(at, 1);
        lines.push(`<attributes>${clefXml(change.clef, change.staff)}</attributes>`);
      }
      const length = ticks(event.onset + event.length) - start;
      const shift = (type: string) =>
        `<direction><direction-type><octave-shift type="${type}" size="8"/></direction-type><staff>${event.staff + 1}</staff></direction>`;
      if (event.octaveStart) lines.push(shift(event.octave > 0 ? "down" : "up"));
      lines.push(...eventXml(event, length, events[i - 1], events[i + 1]));
      if (event.octaveStop) lines.push(shift("stop"));
      now = start + length;
    });
  }
  moveTo(ticks(bar.length));
  for (const change of clefs)
    lines.push(`<attributes>${clefXml(change.clef, change.staff)}</attributes>`);
  return lines;
}

const ticks = (beats: number) => Math.round(beats * TICKS);

function eventXml(event: Event, length: number, before?: Event, after?: Event): string[] {
  const time = event.grace ? "" : `<duration>${length}</duration>`;
  const voice = `<voice>${event.voice}</voice>`;
  const kind = `<type>${event.kind}</type>${"<dot/>".repeat(event.dots)}`;
  const triplet = event.triplet
    ? "<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>"
    : "";
  const staff = `<staff>${event.staff + 1}</staff>`;
  if (!event.notes.length) {
    const rest = event.fullBar ? '<rest measure="yes"/>' : "<rest/>";
    const tuplet =
      event.triplet && event.triplet !== "middle"
        ? `<notations><tuplet type="${event.triplet}"/></notations>`
        : "";
    return [
      `<note>${rest}${time}${voice}${event.fullBar ? "" : kind}${triplet}${staff}${tuplet}</note>`,
    ];
  }
  const joined = (other?: Event) =>
    other?.beam === event.beam && event.beam !== null && other!.notes.length > 0;
  const beam = joined(before) ? (joined(after) ? "continue" : "end") : joined(after) ? "begin" : "";
  return [...event.notes]
    .sort((a, b) => a.line - b.line)
    .map((note, i) => {
      const tuplet =
        !i && event.triplet && event.triplet !== "middle"
          ? `<tuplet type="${event.triplet}"/>`
          : "";
      return `<note>${event.grace ? '<grace slash="yes"/>' : ""}${i ? "<chord/>" : ""}${pitchXml(note)}${time}${ties(note, "tie")}${voice}${kind}${
        note.accidental ? `<accidental>${note.accidental}</accidental>` : ""
      }${triplet}${event.stem ? `<stem>${event.stem}</stem>` : ""}${staff}${
        beam && !i ? `<beam number="1">${beam}</beam>` : ""
      }${notations(note, tuplet)}</note>`;
    });
}

const pitchXml = ({ step, alter, octave }: Note) =>
  `<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ""}<octave>${octave}</octave></pitch>`;

const ties = (note: Note, name: "tie" | "tied") =>
  (note.tieStop ? `<${name} type="stop"/>` : "") + (note.tieStart ? `<${name} type="start"/>` : "");

function notations(note: Note, tuplet: string): string {
  const finger = note.finger ? `<technical><fingering>${note.finger}</fingering></technical>` : "";
  const inside = ties(note, "tied") + tuplet + finger;
  return inside ? `<notations>${inside}</notations>` : "";
}

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

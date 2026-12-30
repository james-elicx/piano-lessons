import { groupByOnset } from "@/lib/score/time";
import type { Hand, Score, ScoreNote } from "@/lib/score/types";

/** A piece this short with bars this empty has room for a finger on every note. */
const SHORT_PIECE_NOTES = 130;
const SPARSE_NOTES_PER_BAR = 8;
/** Silence in a hand that starts a new phrase, in quarter beats. */
const PHRASE_GAP = 1;
/** A hand without a printed finger for this many bars gets a reminder on the next downbeat. */
const REMINDER_BARS = 2;

const NOTE = /<note\b[^>]*?\bid="([^"]+)"[^>]*>[\s\S]*?<\/note>/g;
const FINGERING = /<fingering\b[^>]*>[^<]*<\/fingering>|<fingering\b[^>]*\/>/g;

/** Prints the generated fingers a learner needs, and moves left-hand fingers under the staff. */
export function withFingering(musicxml: string, score: Score): string {
  const written = new Map<string, ScoreNote>();
  for (const note of score.notes) if (!written.has(note.sourceId)) written.set(note.sourceId, note);
  const helpful = helpfulFingers(score);

  // An edition that prints a hand's fingers on one side keeps them all there.
  const sides = { right: "above", left: "below" };
  const settled = new Set<Hand>();
  for (const [xml, id] of musicxml.matchAll(NOTE)) {
    const hand = written.get(id)?.hand;
    const side = /<fingering\b[^>]*\bplacement="(above|below)"/.exec(xml)?.[1];
    if (!hand || !side || settled.has(hand)) continue;
    sides[hand] = side;
    settled.add(hand);
  }

  return musicxml.replace(NOTE, (xml, id: string) => {
    const note = written.get(id);
    if (!note) return xml;
    const placement = sides[note.hand];
    if (/<fingering\b/.test(xml))
      return xml.replace(/<fingering(?![^>]*\bplacement=)/g, `<fingering placement="${placement}"`);
    if (!helpful.has(id)) return xml;
    const technical = `<technical><fingering placement="${placement}">${note.finger}</fingering></technical>`;
    if (xml.includes("</notations>"))
      return xml.replace("</notations>", `${technical}</notations>`);
    return xml.replace(
      /(?=<lyric\b|<play\b|<listen\b|<\/note>)/,
      `<notations>${technical}</notations>`,
    );
  });
}

export const withoutFingering = (musicxml: string) => musicxml.replace(FINGERING, "");

/**
 * Source ids of generated fingers worth printing. A finger on every note is noise: once the hand
 * is in place the next notes follow from it. What a reader needs is where the hand lands.
 */
export function helpfulFingers(score: Score): Set<string> {
  const firstPass = score.notes.filter(
    (note) => score.measures[note.measure]?.pass === 1 && note.finger && !note.grace,
  );
  const bars = new Set(firstPass.map((note) => note.measure)).size;
  const everything =
    firstPass.length <= SHORT_PIECE_NOTES && firstPass.length <= bars * SPARSE_NOTES_PER_BAR;
  const helpful = new Set<string>();

  for (const hand of ["right", "left"] as const) {
    let previous: { notes: ScoreNote[]; end: number } | null = null;
    let position: number | null = null;
    let lastPrintedBar = -Infinity;
    /** Keys already printed with their finger in this bar: a repeated figure needs them once. */
    let inBar = { measure: -1, keys: new Set<string>() };

    for (const { notes } of groupByOnset(firstPass.filter((note) => note.hand === hand))) {
      const first = notes[0];
      const downbeat = Math.abs(first.onset - score.measures[first.measure].onset) < 0.01;
      const repeated = previous !== null && sameKeysAndFingers(previous.notes, notes);
      const newPhrase = previous === null || first.onset - previous.end >= PHRASE_GAP;
      const placed = positionOf(notes, hand);
      const moved = placed !== position;
      const reminder = downbeat && first.measure - lastPrintedBar > REMINDER_BARS;

      if (inBar.measure !== first.measure) inBar = { measure: first.measure, keys: new Set() };
      const key = notes.map((note) => `${note.midi}:${note.finger}`).join();
      const familiar = !everything && inBar.keys.has(key);

      if (
        newPhrase ||
        reminder ||
        (!repeated && !familiar && (everything || moved || notes.length > 1))
      ) {
        for (const note of notes) if (note.fingerSource === "auto") helpful.add(note.sourceId);
        lastPrintedBar = first.measure;
        inBar.keys.add(key);
      }
      position = placed;
      previous = { notes, end: Math.max(...notes.map((note) => note.onset + note.duration)) };
    }
  }
  return helpful;
}

const sameKeysAndFingers = (a: ScoreNote[], b: ScoreNote[]) =>
  a.length === b.length &&
  a.every((note, i) => note.midi === b[i].midi && note.finger === b[i].finger);

/** The white key the thumb rests over, which only changes when the hand moves or crosses. */
function positionOf(notes: ScoreNote[], hand: Hand): number {
  const note = hand === "right" ? notes[0] : notes[notes.length - 1];
  const step = "CDEFGAB".indexOf(note.name[0]) + 7 * Number(/-?\d+$/.exec(note.name)?.[0] ?? 4);
  return hand === "right" ? step - (note.finger! - 1) : step + (note.finger! - 1);
}

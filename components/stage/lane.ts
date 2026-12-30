import { BEAT_EPSILON, inHand, pulseLength, timeSignatureAt } from "@/lib/score/time";
import type { Finger, Hand, HandSelection, Score } from "@/lib/score/types";
import { INK, noteFill, noteInk, prettyName } from "./colours";
import { type Frame, isBlack, LOWEST } from "./geometry";

const VISIBLE_BEATS = 4;
/** A short note needs this much height for its finger number. */
const READABLE_NOTE = 25;
const GAP = 4;

export interface LaneNote {
  midi: number;
  name: string;
  onset: number;
  end: number;
  hand: Hand;
  finger?: Finger;
  grace: boolean;
  /** In a practised hand. */
  practised: boolean;
  /** Inside the practised beats. */
  inRange: boolean;
}

interface LaneLine {
  beat: number;
  /** Printed bar number, on barlines only. */
  bar?: string;
}

export interface Lane {
  notes: LaneNote[];
  lines: LaneLine[];
  startBeat: number;
  endBeat: number;
  /** Longest note, so a held note is found from anywhere inside it. */
  longest: number;
  /** A typical short note of the practised part, in beats. It sets the speed of the lane. */
  shortNote: number;
  /** Written names of the pitches the practised part uses. */
  names: Map<number, string>;
}

export function buildLane(
  score: Score,
  hands: HandSelection,
  startBeat: number,
  endBeat: number,
): Lane {
  const names = new Map<number, string>();
  const lengths: number[] = [];
  let longest = 0;
  const notes = score.notes.map((note): LaneNote => {
    const practised = inHand(note.hand, hands);
    const inRange = note.onset >= startBeat - BEAT_EPSILON && note.onset < endBeat - BEAT_EPSILON;
    if (practised && inRange) {
      if (!names.has(note.midi)) names.set(note.midi, note.name);
      if (!note.grace) lengths.push(note.duration);
    }
    longest = Math.max(longest, note.duration);
    return {
      midi: note.midi,
      name: note.name,
      onset: note.onset,
      end: note.onset + note.duration,
      hand: note.hand,
      finger: note.finger,
      grace: note.grace ?? false,
      practised,
      inRange,
    };
  });
  lengths.sort((a, b) => a - b);

  const lines: LaneLine[] = [];
  for (const measure of score.measures) {
    lines.push({ beat: measure.onset, bar: measure.number });
    const pulse = pulseLength(timeSignatureAt(score, measure.onset));
    for (let at = pulse; at < measure.length - BEAT_EPSILON; at += pulse)
      lines.push({ beat: measure.onset + at });
  }
  return {
    notes,
    lines,
    startBeat,
    endBeat,
    longest,
    shortNote: lengths[Math.floor(lengths.length * 0.15)] ?? 1,
    names,
  };
}

/** Lane speed. About four beats fit, fewer when short notes would be too small to read. */
export function pixelsPerBeat(lane: Lane, laneHeight: number): number {
  const comfortable = laneHeight / VISIBLE_BEATS;
  const forShortNotes = READABLE_NOTE / lane.shortNote;
  return Math.max(comfortable, Math.min(forShortNotes, laneHeight / 1.75));
}

function firstFrom<T>(list: readonly T[], isBefore: (item: T) => boolean): number {
  let low = 0;
  let high = list.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (isBefore(list[middle])) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** Notes on screen between two beats, in score order. */
export function notesBetween(lane: Lane, from: number, to: number): LaneNote[] {
  const found: LaneNote[] = [];
  const first = firstFrom(lane.notes, (n) => n.onset < from - lane.longest);
  for (let i = first; i < lane.notes.length && lane.notes[i].onset <= to; i++)
    if (lane.notes[i].end > from) found.push(lane.notes[i]);
  return found;
}

/** Notes sounding at a beat. A note stops lighting its key just before it ends, so repeats blink. */
export function soundingAt(lane: Lane, beat: number): LaneNote[] {
  return notesBetween(lane, beat, beat + BEAT_EPSILON).filter(
    (n) => beat < n.end - Math.min(0.08, (n.end - n.onset) * 0.25),
  );
}

const alphaOf = (note: LaneNote) => (note.inRange ? (note.practised ? 1 : 0.3) : 0.16);

export function drawLane(ctx: CanvasRenderingContext2D, frame: Frame, lane: Lane, beat: number) {
  const { width, hitY } = frame;
  const perBeat = pixelsPerBeat(lane, hitY);
  const yOf = (at: number) => hitY - (at - beat) * perBeat;
  const last = beat + hitY / perBeat;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, hitY);
  ctx.clip();
  ctx.fillStyle = "#121419";
  ctx.fillRect(0, 0, width, hitY);
  drawColumns(ctx, frame);
  const barNumbers = drawLines(ctx, frame, lane, beat, last, yOf);

  const visible = notesBetween(lane, beat, last);
  // Dim notes go underneath, and black keys go over the white keys they overlap.
  const layer = (n: LaneNote) => (alphaOf(n) === 1 ? 2 : 0) + (isBlack(n.midi) ? 1 : 0);
  for (let z = 0; z < 4; z++)
    for (const note of visible)
      if (layer(note) === z)
        drawNote(ctx, frame, note, yOf(note.onset), yOf(note.end), note.onset <= beat);
  drawBarNumbers(ctx, barNumbers);
  ctx.restore();
}

function drawColumns(ctx: CanvasRenderingContext2D, frame: Frame) {
  ctx.fillStyle = "rgba(0,0,0,0.24)";
  for (const column of frame.columns)
    if (column.black) ctx.fillRect(column.x - column.width / 2, 0, column.width, frame.hitY);
  ctx.fillStyle = "rgba(255,255,255,0.07)";
  for (const { midi, x, width } of frame.columns)
    if (midi % 12 === 0 || midi % 12 === 5)
      ctx.fillRect(Math.round(x - width / 2), 0, 1, frame.hitY);
}

type BarNumber = { text: string; y: number };

function drawLines(
  ctx: CanvasRenderingContext2D,
  frame: Frame,
  lane: Lane,
  beat: number,
  last: number,
  yOf: (beat: number) => number,
): BarNumber[] {
  const numbers: BarNumber[] = [];
  const first = firstFrom(lane.lines, (line) => line.beat < beat - 0.5);
  for (let i = first; i < lane.lines.length && lane.lines[i].beat <= last; i++) {
    const { beat: at, bar } = lane.lines[i];
    const y = Math.round(yOf(at));
    const faint = at < lane.startBeat - BEAT_EPSILON || at > lane.endBeat + BEAT_EPSILON;
    const strength = (bar === undefined ? 0.1 : 0.38) * (faint ? 0.4 : 1);
    ctx.fillStyle = `rgba(255,255,255,${strength})`;
    ctx.fillRect(0, y - (bar === undefined ? 0 : 1), frame.width, bar === undefined ? 1 : 2);
    if (bar !== undefined) numbers.push({ text: bar, y });
  }
  return numbers;
}

function drawBarNumbers(ctx: CanvasRenderingContext2D, numbers: BarNumber[]) {
  ctx.font = `600 15px ${INK.font}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const { text, y } of numbers) {
    const width = Math.max(26, ctx.measureText(text).width + 14);
    ctx.fillStyle = "rgba(18,20,25,0.86)";
    ctx.beginPath();
    ctx.roundRect(6, y - 26, width, 22, 6);
    ctx.fill();
    ctx.fillStyle = INK.soft;
    ctx.fillText(text, 6 + width / 2, y - 14.5);
  }
}

function drawNote(
  ctx: CanvasRenderingContext2D,
  frame: Frame,
  note: LaneNote,
  bottom: number,
  top: number,
  sounding: boolean,
) {
  const column = frame.columns[note.midi - LOWEST];
  const shrink = note.grace ? 0.6 : 1;
  const width = Math.max(8, column.width * (column.black ? 1 : 0.84) * shrink);
  const x = column.x - width / 2;
  const height = Math.max(note.grace ? 10 : 8, bottom - top - GAP);
  const y = bottom - height;
  if (x > frame.width || x + width < 0) return;

  const alpha = alphaOf(note);
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, Math.min(8, width / 3, height / 2));
  ctx.fillStyle = noteFill(note.hand, column.black);
  ctx.fill();
  // The dark edge separates a black key's note from the white key's note it overlaps.
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(14,16,20,0.85)";
  ctx.stroke();
  if (sounding && alpha === 1) {
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK.ink;
    ctx.stroke();
  }

  if (note.practised && note.inRange && !note.grace)
    drawNoteLabel(
      ctx,
      note,
      column.x,
      width,
      Math.max(y, 0),
      Math.min(bottom, frame.hitY),
      column.black,
    );
  ctx.globalAlpha = 1;
}

/** The finger number sits at the leading edge and waits there while the note is held. */
function drawNoteLabel(
  ctx: CanvasRenderingContext2D,
  note: LaneNote,
  x: number,
  width: number,
  top: number,
  bottom: number,
  black: boolean,
) {
  const room = bottom - top;
  const size = Math.round(Math.min(26, Math.max(15, width * 0.62), Math.max(14, room - 3)));
  if (room < 11) return;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = noteInk(black);
  const baseline = bottom - Math.max(2, Math.min(7, (room - size * 0.72) / 2));
  if (note.finger) {
    ctx.font = `700 ${size}px ${INK.font}`;
    ctx.fillText(String(note.finger), x, baseline);
  }
  const nameSize = 14;
  if (room < size + nameSize + 8) return;
  ctx.font = `600 ${nameSize}px ${INK.font}`;
  const name = prettyName(note.name);
  if (ctx.measureText(name).width > width - 4) return;
  ctx.globalAlpha *= 0.82;
  ctx.fillText(name, x, baseline - size * 0.74 - 7);
}

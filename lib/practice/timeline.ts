import {
  BEAT_EPSILON,
  groupByOnset,
  inHand,
  pulseLength,
  TempoMap,
  timeSignatureAt,
} from "@/lib/score/time";
import type { Score, ScoreNote } from "@/lib/score/types";
import type { PracticeConfig } from "./types";

/** Judging windows in real ms, each to either side of the expected time. */
export interface Windows {
  good: number;
  hit: number;
}

/** One key to press at one moment. Both hands may share it, so it can stand for two notes. */
export interface Slot {
  midi: number;
  beat: number;
  pos: number;
  notes: ScoreNote[];
  /** Against the beat, in tempo mode. */
  windows: Windows;
  /** How far before and after `pos` a press still belongs to this slot in tempo mode. */
  early: number;
  late: number;
}

export interface Moment {
  beat: number;
  pos: number;
  notes: ScoreNote[];
  slots: Slot[];
}

/** Of the gap between two strikes of one key, the share in which a press belongs to the nearer. Over
 * half, so that someone who is steadily late on fast repeats is late and not one note ahead. */
const REPEAT_SHARE = 0.6;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** Judging windows for a felt pulse of this many real ms. */
export const windowsFor = (pulseMs: number): Windows => ({
  good: clamp(pulseMs * 0.12, 60, 130),
  hit: clamp(pulseMs * 0.4, 150, 350),
});

/**
 * The practised range as positions: ms at the written tempo, counted from the start of the range.
 * Practice speed is only the rate at which a clock moves through positions, so it can change
 * without moving anything here.
 */
export class PracticeTimeline {
  readonly length: number;
  readonly moments: Moment[];
  readonly slots: Slot[];
  private readonly slotsByMidi = new Map<number, Slot[]>();
  /** Notes nobody has to play here (grace, other hand, outside the range), by pitch. */
  private readonly optional = new Map<number, number[]>();
  private readonly tempo: TempoMap;
  private readonly origin: number;
  /** The last position at which any press can still belong to this pass. */
  closesAt = 0;
  /** Slots in the order in which their windows close. */
  byDeadline: Slot[] = [];

  constructor(
    private readonly score: Score,
    private readonly config: Pick<PracticeConfig, "startBeat" | "endBeat" | "hands">,
  ) {
    const { startBeat, endBeat, hands } = config;
    this.tempo = new TempoMap(score.tempos);
    this.origin = this.tempo.toSeconds(startBeat) * 1000;
    this.length = Math.max(0, this.posOf(endBeat));

    const required: ScoreNote[] = [];
    for (const note of score.notes) {
      const inRange = note.onset >= startBeat - BEAT_EPSILON && note.onset < endBeat - BEAT_EPSILON;
      if (inRange && !note.grace && inHand(note.hand, hands)) required.push(note);
      else push(this.optional, note.midi, this.posOf(note.onset));
    }
    this.moments = groupByOnset(required).map(({ beat, notes }) => {
      const pos = Math.max(0, this.posOf(beat));
      const slots = new Map<number, Slot>();
      for (const note of notes) {
        const slot = slots.get(note.midi);
        if (slot) slot.notes.push(note);
        else
          slots.set(note.midi, {
            midi: note.midi,
            beat,
            pos,
            notes: [note],
            windows: { good: 0, hit: 0 },
            early: 0,
            late: 0,
          });
      }
      return { beat, pos, notes, slots: [...slots.values()] };
    });
    this.slots = this.moments.flatMap((moment) => moment.slots);
    for (const slot of this.slots) push(this.slotsByMidi, slot.midi, slot);
  }

  posOf(beat: number): number {
    return this.tempo.toSeconds(beat) * 1000 - this.origin;
  }

  beatOf(pos: number): number {
    if (pos >= this.length) return this.config.endBeat;
    return this.tempo.toBeat((this.origin + pos) / 1000);
  }

  /** Length of a quarter note at a beat, as a distance in positions. */
  quarterAt(beat: number): number {
    return 60_000 / this.tempo.bpmAt(beat);
  }

  /** Length of the felt pulse at a beat, as a distance in positions. */
  pulseAt(beat: number): number {
    return pulseLength(timeSignatureAt(this.score, beat)) * this.quarterAt(beat);
  }

  slotsOf(midi: number): readonly Slot[] {
    return this.slotsByMidi.get(midi) ?? [];
  }

  hasOptional(midi: number, from: number, to: number): boolean {
    return this.optional.get(midi)?.some((pos) => pos >= from && pos <= to) ?? false;
  }

  /** Windows are real time, so they depend on speed; neighbours wrap around in a loop. */
  setWindows(speed: number, loop: boolean) {
    for (const slot of this.slots) {
      slot.windows = windowsFor(this.pulseAt(slot.beat) / speed);
    }
    for (const same of this.slotsByMidi.values()) {
      same.forEach((slot, i) => {
        const before = same[i - 1]?.pos ?? (loop ? same[same.length - 1].pos - this.length : null);
        const after = same[i + 1]?.pos ?? (loop ? same[0].pos + this.length : null);
        const reach = slot.windows.hit * speed;
        slot.early = before === null ? reach : Math.min(reach, (slot.pos - before) * REPEAT_SHARE);
        slot.late = after === null ? reach : Math.min(reach, (after - slot.pos) * REPEAT_SHARE);
      });
    }
    this.byDeadline = [...this.slots].sort((a, b) => a.pos + a.late - (b.pos + b.late));
    const last = this.byDeadline.at(-1);
    this.closesAt = Math.max(this.length, last ? last.pos + last.late : 0);
  }
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

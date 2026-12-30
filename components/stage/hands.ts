import { BEAT_EPSILON, groupByOnset, inHand, TempoMap } from "@/lib/score/time";
import type { HandSelection, Score } from "@/lib/score/types";
import { prepareReleases } from "@/vendor/openpiano/fingering/release";
import { prepare } from "@/vendor/openpiano/motion/action";
import type { PlayedNote } from "@/vendor/openpiano/score";

/** The hands' own clock starts this long before their first note, in seconds. */
const LEAD_IN = 1;

interface Moment {
  beat: number;
  pitches: number[];
  /** The hands' time at which every finger rests on its key and no key has gone down yet. */
  contact: number;
}

/**
 * What the hands play: the practised hand(s) in the practised range only, so before the first note
 * they already wait at the right keys. The hands run on score time at the written tempo.
 */
export class HandPlan {
  readonly notes: PlayedNote[] = [];
  private readonly moments: Moment[] = [];
  private readonly tempo: TempoMap;
  private readonly origin: number;

  constructor(score: Score, hands: HandSelection, startBeat: number, endBeat: number) {
    this.tempo = new TempoMap(score.tempos);
    const practised = score.notes.filter(
      (n) =>
        inHand(n.hand, hands) &&
        n.onset >= startBeat - BEAT_EPSILON &&
        n.onset < endBeat - BEAT_EPSILON,
    );
    this.origin = this.tempo.toSeconds(practised[0]?.onset ?? startBeat) - LEAD_IN;
    this.notes = practised.map((n, id) => {
      const time = this.tempo.toSeconds(n.onset) - this.origin;
      const release = this.tempo.toSeconds(n.onset + n.duration) - this.origin;
      return {
        id,
        pitch: n.midi,
        time,
        duration: release - time,
        release,
        velocity: n.velocity,
        track: 0,
        channel: 0,
        hand: n.hand,
        finger: n.finger ?? 3,
      };
    });
    // Fingers let go early enough to reach the next key, as a pianist's do.
    prepareReleases(this.notes);

    const down = new Map(prepare(this.notes).events.map((e) => [e.id, e.down]));
    let id = 0;
    for (const group of groupByOnset(practised)) {
      const contact = Math.max(...group.notes.map(() => down.get(id++) ?? 0));
      this.moments.push({ beat: group.beat, pitches: group.notes.map((n) => n.midi), contact });
    }
  }

  /**
   * The hands' time for a playhead position. At a moment that waits for the learner, the hands stop
   * with the fingers on the keys, just before they would push them down.
   */
  timeAt(beat: number, moving: boolean, isAwaited: (midi: number) => boolean): number {
    const time = this.tempo.toSeconds(beat) - this.origin;
    const next = this.moments[this.firstFrom(beat - BEAT_EPSILON)];
    if (!next || time <= next.contact) return time;
    const held = (!moving && next.beat - beat < BEAT_EPSILON) || next.pitches.some(isAwaited);
    return held ? next.contact : time;
  }

  private firstFrom(beat: number): number {
    let low = 0;
    let high = this.moments.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.moments[middle].beat < beat) low = middle + 1;
      else high = middle;
    }
    return low;
  }
}

import type { PracticeStatus } from "@/lib/practice/types";
import { BEAT_EPSILON, inHand, TempoMap } from "@/lib/score/time";
import type { HandSelection, Score, ScoreNote } from "@/lib/score/types";
import { countInPulses, metronomePulses, type Pulse } from "./pulses";

/** A sound that was asked for. */
export interface Scheduled {
  /** Takes it back. False if it is already sounding, and then it keeps sounding. */
  cancel(): boolean;
  /** Lifts the key early. */
  release(): void;
}

/** Where the scheduler sends sound. `PianoAudio` is one. `at` is in the performance.now() timebase. */
export interface ScoreSink {
  readonly outputLatencyMs: number;
  schedule(note: { midi: number; at: number; durationMs: number; velocity: number }): Scheduled;
  click(click: { at: number; accent: boolean }): Scheduled;
}

export interface SchedulerInput {
  now: number;
  status: PracticeStatus;
  beat: number;
  /** The beat a count-in leads to (`PracticeSnapshot.countIn.to`). `startBeat` if left out. */
  countInTo?: number;
  /** When the playhead reaches a beat by itself, or null if it is held before it. For a beat behind
   * the playhead of a loop: when it comes round again. */
  timeAtBeat(beat: number): number | null;
  startBeat: number;
  endBeat: number;
  loop: boolean;
  /** The hands the app plays. */
  play: HandSelection | "none";
  /** Metronome. Count-in clicks always sound. */
  click: boolean;
}

const LOOKAHEAD_MS = 120;
/** A note reached this late still sounds at once: the learner played a gate early, or a frame was
 * slow. It covers the widest early window of the practice engine. Anything older is skipped. */
const CATCH_UP_MS = 400;
/** After a seek, notes this far behind the playhead still count as starting with it. */
const LANDING_MS = 60;
/** The first click may be further behind: it only has to stay well inside one pulse. */
const COUNT_IN_LANDING_MS = 120;
/** A jump beyond the clock by more than this is a seek. */
const SEEK_MS = 1000;
/** Times that moved by less than this are left alone. */
const TOLERANCE_MS = 4;
const MAX_COUNT_IN = 16;
const PASSING_BEATS = 1e-3;

/** Something in the score that makes a sound. */
type Event =
  | { kind: "note"; beat: number; note: ScoreNote }
  | { kind: "click" | "count-in"; beat: number; accent: boolean };

/** An event that was sent to the sink. */
interface Entry {
  event: Event;
  /** 0 for the pass being played, 1 for the next time round the loop, below 0 for earlier ones. */
  pass: number;
  at: number;
  endsAt: number;
  sound: Scheduled;
}

/**
 * Turns the moving playhead into sound. Every frame it looks a short way ahead, works out when each
 * coming event will happen, and compares that with what it already asked for. Speed changes, seeks,
 * gates and loops need no special messages: whatever no longer fits is taken back and asked again.
 */
export class ScoreScheduler {
  private readonly tempo: TempoMap;
  private readonly notes: Event[];
  private readonly clicks: Event[];
  private countIn: { to: number; events: Event[] } = { to: NaN, events: [] };

  private entries: Entry[] = [];
  /** Nothing before this beat sounds in the current pass. */
  private floor = 0;
  /** The same for the clicks of a count-in, which passes beats that must stay silent. */
  private countInFloor = 0;
  private speed = 1;
  private previous: SchedulerInput | null = null;

  constructor(
    private readonly score: Score,
    private readonly sink: ScoreSink,
  ) {
    this.tempo = new TempoMap(score.tempos);
    this.notes = score.notes.map((note) => ({ kind: "note", beat: note.onset, note }));
    this.clicks = pulseEvents("click", metronomePulses(score));
  }

  sync(input: SchedulerInput) {
    const { status } = input;
    if (status === "idle") {
      this.stop();
      return;
    }
    if (status === "paused" || status === "finished") {
      this.rest(input);
      return;
    }
    this.speed = this.measureSpeed(input);
    this.follow(input);

    this.takeBack((entry) => {
      if (entry.at <= input.now) return false;
      if (!wanted(entry.event, input)) return true;
      const at = this.timeOf(entry.event.beat, entry.pass, input);
      return at === null || Math.abs(at - entry.at) > TOLERANCE_MS;
    });
    this.scheduleAhead(input);
    this.forget(input);
    this.previous = input;
  }

  /** Silences everything and forgets the position. Call it when seeking, so nothing is caught up. */
  stop() {
    this.takeBack(() => true);
    for (const { sound } of this.entries) sound.release();
    this.entries = [];
    this.previous = null;
  }

  /** The playhead stands still and will not go on by itself. */
  private rest(input: SchedulerInput) {
    const { previous } = this;
    const rested = previous?.status === "paused" || previous?.status === "finished";
    if (previous && rested && Math.abs(previous.beat - input.beat) > BEAT_EPSILON) {
      this.stop();
      return;
    }
    this.takeBack(({ at }) => at > input.now);
    // The last notes of a pass ring for their full length. A pause lifts them.
    if (input.status === "paused") for (const { sound } of this.entries) sound.release();
    if (previous) this.previous = input;
  }

  /** Decides whether the playhead moved on, wrapped around the loop, or jumped. */
  private follow(input: SchedulerInput) {
    const { previous } = this;
    if (!previous) return this.land(input);
    const paused = previous.status === "paused" || previous.status === "finished";
    const elapsed = paused ? 0 : input.now - previous.now;
    const moved = this.realMs(previous.beat, input.beat, originOf(input));
    if (input.status === "count-in") {
      const same = previous.status === "count-in" && originOf(previous) === originOf(input);
      if (!same || moved < -TOLERANCE_MS) return this.land(input);
    }
    if (elapsed > SEEK_MS && previous.status !== "waiting") return this.land(input);

    if (moved < -TOLERANCE_MS) {
      const toEnd = this.realMs(previous.beat, input.endBeat, input.startBeat);
      const fromStart = this.realMs(input.startBeat, input.beat, input.startBeat);
      const wrapped = input.loop && toEnd < elapsed + SEEK_MS && fromStart < elapsed + LANDING_MS;
      if (!wrapped) return this.land(input);
      for (const entry of this.entries) entry.pass--;
      this.floor = input.startBeat;
    } else if (moved > elapsed + SEEK_MS) {
      return this.land(input);
    }
    // A hand or the metronome switched on now starts from here, not from what was just passed.
    if (previous.play !== input.play || previous.click !== input.click) {
      this.floor = Math.max(this.floor, input.beat - BEAT_EPSILON);
    }
  }

  private land(input: SchedulerInput) {
    this.stop();
    if (input.status === "count-in") {
      this.floor = originOf(input);
      this.countInFloor = this.beatBefore(input.beat, COUNT_IN_LANDING_MS, this.floor);
      return;
    }
    const intoRange = this.realMs(input.startBeat, input.beat, input.startBeat);
    // The first frame of a pass can be slow. The first notes must not be lost to that.
    this.floor =
      intoRange >= 0 && intoRange < CATCH_UP_MS
        ? input.startBeat
        : this.beatBefore(input.beat, LANDING_MS, input.startBeat);
  }

  private takeBack(when: (entry: Entry) => boolean) {
    this.entries = this.entries.filter((entry) => !(when(entry) && entry.sound.cancel()));
  }

  private scheduleAhead(input: SchedulerInput) {
    const horizon = input.now + Math.max(LOOKAHEAD_MS, this.sink.outputLatencyMs + 80);
    const origin = originOf(input);
    const oldest = this.beatBefore(input.beat, CATCH_UP_MS, origin);
    const from = Math.max(this.floor, oldest);
    const askFor = (events: readonly Event[], pass: number, first: number, end: number) => {
      for (let i = firstAtOrAfter(events, first); i < events.length; i++) {
        const event = events[i];
        if (event.beat >= end - BEAT_EPSILON) break;
        const at = this.timeOf(event.beat, pass, input);
        if (at === null || at > horizon) break;
        if (at < input.now - CATCH_UP_MS || !wanted(event, input)) continue;
        if (this.entries.some((entry) => entry.event === event && entry.pass === pass)) continue;
        this.ask(event, pass, Math.max(at, input.now), input);
      }
    };
    if (input.status === "count-in") {
      askFor(this.countInFor(origin), 0, Math.max(this.countInFloor, oldest), origin);
    }
    for (const events of [this.notes, this.clicks]) {
      askFor(events, 0, Math.max(from, input.startBeat), input.endBeat);
      if (input.loop) askFor(events, 1, input.startBeat, input.endBeat);
    }
  }

  private ask(event: Event, pass: number, at: number, input: SchedulerInput) {
    let durationMs = 0;
    let sound: Scheduled;
    if (event.kind === "note") {
      const { midi, velocity, onset, duration } = event.note;
      durationMs = this.realMs(onset, Math.min(onset + duration, input.endBeat), originOf(input));
      sound = this.sink.schedule({ midi, at, durationMs, velocity });
    } else {
      sound = this.sink.click({ at, accent: event.accent });
    }
    this.entries.push({ event, pass, at, endsAt: at + durationMs, sound });
  }

  /** Entries stay while they ring, and as long as the playhead is near enough to ask for them again. */
  private forget(input: SchedulerInput) {
    const oldest = this.beatBefore(input.beat, 2 * CATCH_UP_MS, originOf(input));
    this.entries = this.entries.filter(({ event, pass, at, endsAt }) => {
      if (endsAt > input.now) return true;
      return pass > 0 ? at > input.now - SEEK_MS : pass === 0 && event.beat >= oldest;
    });
  }

  private timeOf(beat: number, pass: number, input: SchedulerInput): number | null {
    const waiting = input.status === "waiting";
    // At a gate the playhead is on the beat, but the beat has not happened yet.
    const passed = waiting ? beat < input.beat - BEAT_EPSILON : beat <= input.beat;
    if (pass === 0 && passed) return input.now - this.realMs(beat, input.beat, originOf(input));
    if (waiting || pass < 0) return null;
    // For a beat behind the playhead, `timeAtBeat` answers for the next time round the loop.
    if (pass > 0 && !(input.loop && beat < input.beat - BEAT_EPSILON)) return null;
    // The playhead does reach a gate by itself, but must not sound it: it has to get beyond.
    const beyond = Math.min(beat + PASSING_BEATS, input.endBeat);
    return input.timeAtBeat(beyond) === null ? null : input.timeAtBeat(beat);
  }

  /** Practice speed, read from how fast the playhead is about to move. */
  private measureSpeed(input: SchedulerInput) {
    const origin = originOf(input);
    const from = Math.max(input.beat, origin);
    for (const step of [1, 0.25, 0.05]) {
      const middle = from + step / 2;
      const far = from + step;
      if (far > input.endBeat) continue;
      const first = input.timeAtBeat(middle);
      const second = input.timeAtBeat(far);
      // While it catches up after an early key, near beats all answer "now".
      if (first === null || second === null || first <= input.now + 1) continue;
      return this.scoreMs(middle, far, origin) / (second - first);
    }
    return this.speed;
  }

  /** ms between two beats at the written tempo. A count-in runs at the tempo it leads into. */
  private scoreMs(from: number, to: number, origin: number) {
    return this.position(to, origin) - this.position(from, origin);
  }

  private position(beat: number, origin: number) {
    if (beat >= origin) return this.tempo.toSeconds(beat) * 1000;
    const start = this.tempo.toSeconds(origin) * 1000;
    return start - ((origin - beat) * 60_000) / this.tempo.bpmAt(origin);
  }

  private realMs(from: number, to: number, origin: number) {
    return this.scoreMs(from, to, origin) / this.speed;
  }

  private beatBefore(beat: number, ms: number, origin: number) {
    if (beat < origin) return beat - (ms * this.speed * this.tempo.bpmAt(origin)) / 60_000;
    return this.tempo.toBeat(this.tempo.toSeconds(beat) - (ms * this.speed) / 1000);
  }

  private countInFor(to: number) {
    if (this.countIn.to !== to) {
      const pulses = countInPulses(this.score, to, MAX_COUNT_IN);
      this.countIn = { to, events: pulseEvents("count-in", pulses) };
    }
    return this.countIn.events;
  }
}

/** Beats below this one are counted, at the tempo of this one, rather than played. */
const originOf = ({ status, startBeat, countInTo }: SchedulerInput) =>
  status === "count-in" ? (countInTo ?? startBeat) : startBeat;

const pulseEvents = (kind: "click" | "count-in", pulses: Pulse[]): Event[] =>
  pulses.map((pulse) => ({ kind, ...pulse }));

function wanted(event: Event, { status, click, play }: SchedulerInput) {
  if (event.kind === "count-in") return status === "count-in";
  if (event.kind === "click") return click;
  return play !== "none" && "note" in event && inHand(event.note.hand, play);
}

function firstAtOrAfter(events: readonly Event[], beat: number) {
  let low = 0;
  let high = events.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (events[middle].beat < beat - BEAT_EPSILON) low = middle + 1;
    else high = middle;
  }
  return low;
}

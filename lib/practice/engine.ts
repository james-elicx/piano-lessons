import { measureIndexAt } from "@/lib/score/time";
import type { Score } from "@/lib/score/types";
import { offBy, Rhythm, type Due } from "./rhythm";
import { summarise, type JudgedNote } from "./summary";
import { PracticeTimeline, windowsFor, type Moment, type Slot, type Windows } from "./timeline";
import type {
  Gate,
  Judgement,
  NoteResult,
  Now,
  PracticeConfig,
  PracticeEvent,
  PracticeSnapshot,
  PracticeStatus,
} from "./types";

/** A released key still counts towards its chord for this long, so chords may be rolled. */
const CHORD_MEMORY_MS = 350;
/** A key of the moment just completed may bounce or arrive twice within this time. */
const DOUBLE_MS = 350;
/** Fast playing: keys for the next moments wait this long for the current one to complete. */
const LOOKAHEAD_MS = 250;
const LOOKAHEAD_GATES = 2;
/** Time the playhead takes to catch up after an early key. */
const GLIDE_MS = 120;
/** MIDI events can reach us a little after a frame with a later time. Nothing is final before. */
const SETTLE_MS = 40;
/** In tempo mode a gap this long between frames means the tab was frozen, not that notes were missed. */
const STALL_MS = 1000;
const MIN_SPEED = 0.25;
const MAX_SPEED = 1.5;
/** Tolerance when comparing positions, in ms. */
const EPSILON = 1e-6;

interface Press {
  midi: number;
  time: Now;
  releasedAt: Now | null;
}

/** Where the playhead last started moving, and the count-in up to there. */
interface Entry {
  pos: number;
  beat: number;
  /** Length of a count-in pulse, as a distance in positions. */
  pulse: number;
  pulses: number;
}

interface EarlyPress extends Press {
  /** Whether it is a wrong key if its moment does not come in time. */
  suspect: boolean;
}

interface Pass {
  /** Where it began: the range start, or where the learner jumped to. */
  startBeat: number;
  startPos: number;
  /** Slowest speed used in it. */
  speed: number;
  /** Slots already judged: true for a hit, false for a miss. */
  judged: Map<Slot, boolean>;
  notes: JudgedNote[];
  /** Everything before these is judged (indexes into byDeadline and moments). */
  swept: number;
  moment: number;
}

/**
 * Follows a learner through a range of a score.
 *
 * Positions (ms at the written tempo, see PracticeTimeline) are unrolled over loops: pass n covers
 * n * length to (n + 1) * length. A count-in runs from below up to the position it leads to,
 * whatever was played there before. One clock maps time to position. In tempo mode it just runs. In
 * wait mode each completed moment sets it again, and the playhead is that clock held back at the
 * next gate. Timing is measured against the clock in tempo mode, and against the learner's own pace
 * (see Rhythm) in wait mode.
 */
export class PracticeEngine {
  private timeline: PracticeTimeline;
  private current: PracticeConfig;
  private latencyMs: number;
  private state: "idle" | "active" | "paused" | "finished" = "idle";

  private clock = { pos: 0, time: 0 };
  /** Playhead position, never moving backwards within a run. */
  private shown = 0;
  private glide = { offset: 0, at: 0 };
  private entry: Entry;
  private lastTick: Now = -Infinity;
  /** Latest time seen in any call. */
  private lastSeen: Now = -Infinity;

  private readonly passes = new Map<number, Pass>();
  /** First pass that has no summary yet. */
  private openPass = 0;
  private completedPasses = 0;
  /** The pass to stop after when not looping. */
  private lastPass = 0;

  // Wait mode
  private gateIndex = 0;
  private rhythm = new Rhythm();
  /** When the gate being played was due. Null until its first key. */
  private due: Due | null = null;
  private readonly presses = new Map<number, Press>();
  private early: EarlyPress[] = [];
  private completed: { gate: number; time: Now } | null = null;
  /** Which gate last used each key, to tell a repeated note from a nervous double. */
  private readonly lastUse = new Map<number, { gate: number; time: Now }>();

  private view: PracticeSnapshot;
  private readonly listeners = new Set<(event: PracticeEvent) => void>();
  private queue: PracticeEvent[] = [];
  private flushing = false;
  private answers: NoteResult[] = [];

  constructor(
    private readonly score: Score,
    config: PracticeConfig,
    options: { latencyMs?: number } = {},
  ) {
    this.current = withSafeSpeed(config);
    this.latencyMs = options.latencyMs ?? 0;
    this.timeline = this.buildTimeline();
    this.entry = this.entryAt(0, 0);
    this.view = { status: "idle", beat: config.startBeat, gate: null, countIn: null, passes: 0 };
    this.view = this.look();
  }

  get config(): PracticeConfig {
    return this.current;
  }

  get snapshot(): PracticeSnapshot {
    return this.view;
  }

  /** Applies at once. Speed changes keep the playhead where it is. Range, hands or mode changes
   * stop and rewind to the start of the range. */
  configure(change: Partial<PracticeConfig>, now: Now) {
    const before = this.current;
    const next = withSafeSpeed({ ...before, ...change });
    const restart = (["mode", "hands", "startBeat", "endBeat"] as const).some(
      (key) => next[key] !== before[key],
    );
    if (restart) {
      this.current = next;
      this.timeline = this.buildTimeline();
      this.reset();
    } else {
      const at = this.see(now);
      if (this.state === "active" && next.speed !== before.speed)
        this.clock = { pos: this.clockAt(at), time: at };
      if (before.loop && !next.loop)
        this.lastPass = Math.max(this.openPass, this.passAt(this.place()));
      this.current = next;
      this.timeline.setWindows(next.speed, this.looping);
      for (const [index, pass] of this.passes) {
        const begun = index * this.timeline.length < this.place();
        pass.speed = begun ? Math.min(pass.speed, next.speed) : next.speed;
        pass.swept = 0;
      }
    }
    this.publish();
  }

  setLatency(ms: number) {
    this.latencyMs = ms;
  }

  /** From the start of the range, with a count-in if configured (never in wait mode). */
  start(now: Now) {
    this.reset();
    this.lastSeen = this.lastTick = now;
    const { mode, countInPulses } = this.current;
    this.enter(0, mode === "wait" ? 0 : countInPulses, now);
    this.state = "active";
    if (this.timeline.length <= EPSILON) this.closePass();
    this.publish();
  }

  pause(now: Now) {
    if (this.state === "active") this.freeze(this.see(now));
    this.publish();
  }

  /** Goes on from where it was paused. Tempo mode counts in first if configured, because the
   * learner's hands have to get back to the keys. */
  resume(now: Now) {
    if (this.state === "paused") {
      const at = this.see(now);
      const { mode, countInPulses } = this.current;
      this.lastTick = at;
      if (mode === "tempo" && this.clock.pos < this.limit())
        this.enter(this.clock.pos, countInPulses, at);
      this.clock.time = at;
      this.state = "active";
    }
    this.publish();
  }

  /** Jumps inside the range and starts the pass afresh from there. Keeps running if it was running,
   * otherwise it is paused at the new place. */
  seek(beat: number, now: Now) {
    const at = this.see(now);
    const { startBeat, endBeat } = this.current;
    const target = Math.min(endBeat, Math.max(startBeat, beat));
    const pass =
      this.state === "active" || this.state === "paused"
        ? Math.max(this.openPass, this.passAt(this.place()))
        : 0;
    if (this.state === "idle" || this.state === "finished") this.reset();
    while (this.openPass < pass) this.closePass();
    if (this.state !== "active") this.state = "paused";

    const offset = this.timeline.posOf(target);
    this.passes.clear();
    this.passes.set(pass, this.newPass(target, offset));
    this.forgetPresses();
    this.completed = null;
    this.lastUse.clear();
    const { moments, length } = this.timeline;
    const next = moments.findIndex((moment) => moment.pos >= offset - EPSILON);
    this.gateIndex = pass * moments.length + (next < 0 ? moments.length : next);
    this.enter(pass * length + offset, 0, at);
    this.glide.offset = 0;
    this.lastTick = at;
    this.publish();
  }

  stop(now: Now) {
    this.see(now);
    this.reset();
    this.publish();
  }

  /** Call every frame. */
  tick(now: Now): PracticeSnapshot {
    const stalled = this.pauseIfStalled(now);
    const at = this.see(now);
    if (this.state === "active" && !stalled) {
      // Waiting for the frame after gives queued MIDI events, which carry their own time, a chance
      // to arrive before anything is called missed.
      const settled = Math.min(this.lastTick, at - SETTLE_MS) - this.latencyMs;
      this.settle(this.current.mode === "listen" ? at : settled);
    }
    this.lastTick = at;
    this.publish();
    return this.view;
  }

  /** Returns what this key was judged as. Empty when it was ignored, repeated a key of the current
   * chord, or is held back until the current chord completes. */
  noteOn(midi: number, now: Now): NoteResult[] {
    this.answers = [];
    if (this.state === "active" && this.current.mode !== "listen" && !this.pauseIfStalled(now)) {
      this.see(now);
      const time = now - this.latencyMs;
      this.settle(time);
      this.answers = [];
      if (this.isActive()) {
        if (this.current.mode === "wait") this.pressWait({ midi, time, releasedAt: null });
        else this.pressTempo(midi, time);
      }
    }
    const { answers } = this;
    this.publish();
    return answers;
  }

  noteOff(midi: number, now: Now) {
    const time = now - this.latencyMs;
    for (const press of [this.presses.get(midi), ...this.early])
      if (press?.midi === midi && press.releasedAt === null && press.time <= time)
        press.releasedAt = time;
  }

  /** The device is gone or the tab is hidden: no key is down any more. */
  releaseAll(now: Now) {
    const time = now - this.latencyMs;
    for (const press of this.presses.values()) press.releasedAt ??= time;
    this.early = [];
    this.publish();
  }

  subscribe(listener: (event: PracticeEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** The time at which the playhead will reach a beat, in this pass or the next one of a loop. Null
   * if it will not get there by itself. During a count-in, beats that are still to be counted are
   * meant as such, not as the music that is written there. */
  timeAtBeat(beat: number, now: Now): Now | null {
    const { startBeat, endBeat, speed } = this.current;
    if (this.state !== "active" || beat > endBeat) return null;
    const at = Math.max(now, this.lastSeen);
    const from = Math.max(this.shown, this.playheadAt(at));
    const { entry } = this;
    const counted = entry.pos + (beat - entry.beat) * this.timeline.quarterAt(entry.beat);
    if (beat < entry.beat && counted >= from - EPSILON)
      return Math.max(at, this.clock.time + (counted - this.clock.pos) / speed);
    if (beat < startBeat) return null;
    const next = Math.max(from, entry.pos);
    const pass = this.passAt(next);
    let pos = pass * this.timeline.length + this.timeline.posOf(beat);
    if (pos < next - EPSILON && (this.looping || pass < this.lastPass)) pos += this.timeline.length;
    if (pos < next - EPSILON || pos > this.limit() + EPSILON) return null;
    if (this.isHeldAt(from)) return null;
    return Math.max(at, this.clock.time + (pos - this.clock.pos) / speed);
  }

  // The clock

  private get looping() {
    return this.current.loop && this.timeline.length > EPSILON;
  }

  private clockAt(time: Now) {
    return this.clock.pos + (time - this.clock.time) * this.current.speed;
  }

  private playheadAt(time: Now) {
    const left = 1 - Math.min(1, Math.max(0, (time - this.glide.at) / GLIDE_MS));
    return Math.min(this.limit(), this.clockAt(time) - this.glide.offset * left * left);
  }

  /** The playhead cannot pass this by itself. */
  private limit() {
    const gate = this.current.mode === "wait" ? this.gatePos(this.gateIndex) : null;
    if (gate !== null) return gate;
    return this.looping ? Infinity : (this.lastPass + 1) * this.timeline.length;
  }

  private isHeldAt(pos: number) {
    return (
      this.current.mode === "wait" &&
      this.gateAt(this.gateIndex) !== null &&
      pos >= this.limit() - EPSILON
    );
  }

  private passAt(pos: number) {
    const { length } = this.timeline;
    if (length <= EPSILON) return 0;
    const pass = Math.max(0, Math.floor((pos + EPSILON) / length));
    return this.looping ? pass : Math.min(this.lastPass, pass);
  }

  private beatAt(pos: number) {
    const { entry } = this;
    if (pos < entry.pos - EPSILON)
      return entry.beat + (pos - entry.pos) / this.timeline.quarterAt(entry.beat);
    return this.musicAt(pos);
  }

  /** The playhead, or where the count-in leads to. */
  private place() {
    return Math.max(this.shown, this.entry.pos);
  }

  private entryAt(pos: number, pulses: number): Entry {
    const beat = this.musicAt(pos);
    return { pos, beat, pulse: this.timeline.pulseAt(beat), pulses };
  }

  /** Puts the playhead a count-in before `pos`. */
  private enter(pos: number, pulses: number, time: Now) {
    this.entry = this.entryAt(pos, pulses);
    this.shown = pos - pulses * this.entry.pulse;
    this.clock = { pos: this.shown, time };
  }

  private musicAt(pos: number) {
    return this.timeline.beatOf(pos - this.passAt(pos) * this.timeline.length);
  }

  /** Wait mode: the music is at `pos` at `time`. The playhead follows smoothly. */
  private setClock(pos: number, time: Now) {
    const at = this.lastSeen;
    const before = Math.max(this.shown, this.playheadAt(at));
    this.clock = { pos, time };
    this.glide = { offset: Math.max(0, this.clockAt(at) - before), at };
  }

  private see(now: Now) {
    this.lastSeen = Math.max(this.lastSeen, now);
    return this.lastSeen;
  }

  private isActive() {
    return this.state === "active";
  }

  private pauseIfStalled(now: Now) {
    const stalled =
      this.state === "active" && this.current.mode === "tempo" && now - this.lastSeen > STALL_MS;
    if (stalled) this.freeze(this.lastSeen);
    return stalled;
  }

  private freeze(at: Now) {
    this.shown = Math.max(this.shown, this.playheadAt(at));
    this.clock = { pos: this.current.mode === "wait" ? this.shown : this.clockAt(at), time: at };
    // A count-in that is cut off is counted again from its first pulse.
    if (this.current.mode === "tempo" && this.shown < this.entry.pos)
      this.shown = this.clock.pos = this.entry.pos;
    this.glide.offset = 0;
    this.early = [];
    this.due = null;
    this.rhythm.interrupt();
    this.state = "paused";
  }

  private reset() {
    this.state = "idle";
    this.glide.offset = 0;
    this.passes.clear();
    this.openPass = this.completedPasses = this.lastPass = this.gateIndex = 0;
    this.enter(0, 0, 0);
    this.completed = null;
    this.lastUse.clear();
    this.forgetPresses();
    this.rhythm = new Rhythm();
  }

  private forgetPresses() {
    this.presses.clear();
    this.early = [];
    this.due = null;
    this.rhythm.startPass();
  }

  private buildTimeline() {
    const timeline = new PracticeTimeline(this.score, this.current);
    timeline.setWindows(this.current.speed, this.current.loop);
    return timeline;
  }

  // Passes

  private newPass(startBeat: number, startPos: number): Pass {
    return {
      startBeat,
      startPos,
      speed: this.current.speed,
      judged: new Map(),
      notes: [],
      swept: 0,
      moment: 0,
    };
  }

  private passRecord(index: number): Pass {
    let pass = this.passes.get(index);
    if (!pass) this.passes.set(index, (pass = this.newPass(this.current.startBeat, 0)));
    return pass;
  }

  /** Everything that time alone decides, up to `time`. */
  private settle(time: Now) {
    const { mode } = this.current;
    if (mode === "wait") this.expireEarly(time);
    const pos = Math.min(this.clockAt(time), mode === "tempo" ? Infinity : this.limit());
    const { length, closesAt } = this.timeline;
    while (this.isActive()) {
      const start = this.openPass * length;
      if (mode === "tempo") this.sweepMissed(this.openPass, pos);
      if (pos < start + (mode === "tempo" ? closesAt : length) - EPSILON) break;
      this.closePass();
    }
    if (mode !== "tempo" || !this.looping) return;
    for (let next = this.openPass + 1; next * length < pos; next++) this.sweepMissed(next, pos);
  }

  private sweepMissed(index: number, pos: number) {
    const pass = this.passRecord(index);
    const { byDeadline, length } = this.timeline;
    for (; pass.swept < byDeadline.length; pass.swept++) {
      const slot = byDeadline[pass.swept];
      if (index * length + slot.pos + slot.late >= pos) break;
      if (!pass.judged.has(slot) && slot.pos >= pass.startPos - EPSILON)
        this.judge(index, slot, null);
    }
  }

  private closePass() {
    const { mode } = this.current;
    const index = this.openPass;
    if (mode === "tempo") this.sweepMissed(index, Infinity);
    if (mode !== "listen") {
      const { startBeat, speed, notes } = this.passRecord(index);
      const summary = summarise(this.score, { ...this.current, startBeat, speed }, notes);
      this.queue.push({ type: "pass", summary, pass: index });
    }
    this.passes.delete(index);
    this.completedPasses++;
    this.openPass++;
    if (!this.looping && index >= this.lastPass) {
      this.state = "finished";
      this.shown = (index + 1) * this.timeline.length;
    }
  }

  /** `deltaMs` is null when the note was missed. `played` tells the learner's pace in wait mode. */
  private judge(
    passIndex: number,
    slot: Slot,
    deltaMs: number | null,
    windows: Windows = slot.windows,
    played?: JudgedNote["played"],
  ) {
    const pass = this.passRecord(passIndex);
    pass.judged.set(slot, deltaMs !== null);
    let judgement: Judgement = "good";
    if (deltaMs === null) judgement = "missed";
    else if (Math.abs(deltaMs) > windows.good) judgement = deltaMs < 0 ? "early" : "late";
    for (const note of slot.notes)
      this.report(
        pass,
        {
          judgement,
          midi: slot.midi,
          note,
          deltaMs,
          goodWithinMs: deltaMs === null ? null : windows.good,
          beat: slot.beat,
          measure: note.measure,
          pass: passIndex,
        },
        windows,
        played,
      );
  }

  private wrong(midi: number, pos: number) {
    const at = Math.max(this.entry.pos, pos);
    const pass = Math.max(this.openPass, this.passAt(at));
    const beat = this.beatAt(at);
    const measure = measureIndexAt(this.score, beat);
    this.report(this.passRecord(pass), {
      judgement: "wrong",
      midi,
      note: null,
      deltaMs: null,
      goodWithinMs: null,
      beat,
      measure,
      pass,
    });
  }

  private report(pass: Pass, result: NoteResult, windows?: Windows, played?: JudgedNote["played"]) {
    pass.notes.push({ result, windows: windows ?? { good: 0, hit: 0 }, played });
    this.answers.push(result);
    this.queue.push({ type: "result", result });
  }

  /** A note the learner need not play, sounding around here: an ornament or the other hand. */
  private isOptional(midi: number, from: number, to: number) {
    const { length } = this.timeline;
    const pulse = this.timeline.pulseAt(this.beatAt(Math.max(this.entry.pos, to)));
    const base = this.passAt(to) * length;
    const shifts = this.looping ? [base - length, base, base + length] : [base];
    return shifts.some((shift) =>
      this.timeline.hasOptional(midi, from - pulse - shift, to + pulse - shift),
    );
  }

  // Tempo mode

  private pressTempo(midi: number, time: Now) {
    const pos = this.clockAt(time);
    const { length } = this.timeline;
    const slots = this.timeline.slotsOf(midi);
    const reach = 350 * this.current.speed;
    const last = this.looping ? Math.floor((pos + reach) / length) : this.lastPass;
    let repeated = false;
    for (let index = this.openPass; index <= last; index++) {
      const pass = this.passRecord(index);
      for (const slot of slots) {
        const delta = pos - index * length - slot.pos;
        if (slot.pos < pass.startPos - EPSILON) continue;
        const judged = pass.judged.get(slot);
        if (judged === undefined && delta >= -slot.early && delta <= slot.late)
          return this.judge(index, slot, delta / this.current.speed);
        if (judged && Math.abs(delta) <= slot.windows.hit * this.current.speed) repeated = true;
      }
    }
    if (repeated || this.isOptional(midi, pos, pos)) return;
    // Noodling before the beat of entry or after the last one is nobody's business.
    const { speed } = this.current;
    const lead = windowsFor(this.entry.pulse / speed).hit * speed;
    if (pos < this.entry.pos - lead || (!this.looping && pos >= (this.lastPass + 1) * length))
      return;
    this.wrong(midi, pos);
  }

  // Wait mode

  private gateAt(index: number): Moment | null {
    const { moments } = this.timeline;
    if (!moments.length) return null;
    if (!this.looping && index >= moments.length * (this.lastPass + 1)) return null;
    return moments[index % moments.length];
  }

  private gatePass(index: number) {
    return Math.floor(index / this.timeline.moments.length);
  }

  private gatePos(index: number): number | null {
    const gate = this.gateAt(index);
    return gate && this.gatePass(index) * this.timeline.length + gate.pos;
  }

  private pressWait(press: Press) {
    const { midi, time } = press;
    const slot = this.slotIn(this.gateIndex, midi);
    const inChord = this.presses.get(midi);
    const repeats = inChord !== undefined && counts(inChord, time);
    if (slot && !repeats) return this.accept(slot, press);

    const pos = Math.min(this.clockAt(time), this.limit());
    const before = this.completed;
    const doubles =
      before !== null &&
      time - before.time <= DOUBLE_MS &&
      this.slotIn(before.gate, midi) !== undefined;
    const from = Math.min(pos, (before && this.gatePos(before.gate)) ?? pos);
    const to = this.gatePos(this.gateIndex) ?? pos;
    const harmless = repeats || doubles || this.isOptional(midi, from, to);

    if (this.isForLaterGate(midi, time)) this.early.push({ ...press, suspect: !harmless });
    else if (!harmless) this.wrong(midi, pos);
  }

  private slotIn(gate: number, midi: number) {
    return this.gateAt(gate)?.slots.find((slot) => slot.midi === midi);
  }

  private isForLaterGate(midi: number, time: Now) {
    for (let index = this.gateIndex + 1; index <= this.gateIndex + LOOKAHEAD_GATES; index++) {
      if (!this.slotIn(index, midi)) continue;
      // A key struck again is only the next note if about that much time has gone by.
      const use = this.lastUse.get(midi);
      if (!use) return true;
      const written = (this.gatePos(index) ?? 0) - (this.gatePos(use.gate) ?? 0);
      return time - use.time >= (written * this.rhythm.stretchAt(this.current.speed)) / 2;
    }
    return false;
  }

  private accept(slot: Slot, press: Press) {
    const passIndex = this.gatePass(this.gateIndex);
    const pos = passIndex * this.timeline.length + slot.pos;
    const pulse = this.timeline.pulseAt(slot.beat);
    const { speed } = this.current;
    while (this.openPass < passIndex) this.closePass();
    if (!this.due) {
      if (!this.rhythm.started) this.setClock(pos, press.time);
      this.due = this.rhythm.arrive(pos, press.time, pulse, speed);
    }
    this.presses.set(press.midi, press);
    this.lastUse.set(press.midi, { gate: this.gateIndex, time: press.time });
    // A chord may take several tries. The first one tells how well it was timed.
    if (!this.passRecord(passIndex).judged.has(slot))
      this.judge(passIndex, slot, offBy(this.due, press.time), this.due.windows, {
        pos: slot.pos,
        time: press.time,
        stretch: this.due.stretch,
      });

    const chord = this.gateAt(this.gateIndex)?.slots.map(({ midi }) => this.presses.get(midi));
    if (chord?.every((part) => part && counts(part, press.time))) {
      const times = chord.map((part) => part?.time ?? press.time);
      const time = Math.max(...times);
      this.rhythm.completed(pos, Math.min(...times), time, pulse, speed);
      this.due = null;
      this.setClock(pos, time);
      this.completed = { gate: this.gateIndex, time };
      this.gateIndex++;
      this.presses.clear();
      if (this.gatePass(this.gateIndex) !== passIndex) this.rhythm.startPass();
      const waiting = this.early;
      this.early = [];
      for (const next of waiting) this.pressWait(next);
    }
  }

  private expireEarly(time: Now) {
    const expired = this.early.filter((press) => time - press.time > LOOKAHEAD_MS);
    if (!expired.length) return;
    this.early = this.early.filter((press) => !expired.includes(press));
    for (const press of expired) {
      if (this.slotIn(this.gateIndex, press.midi)) this.presses.set(press.midi, press);
      else if (press.suspect)
        this.wrong(press.midi, Math.min(this.clockAt(press.time), this.limit()));
    }
  }

  // What the outside sees

  private publish() {
    if (this.state === "active") this.shown = Math.max(this.shown, this.playheadAt(this.lastSeen));
    const before = this.view;
    this.view = this.look();
    if (this.view.status !== before.status)
      this.queue.push({ type: "status", status: this.view.status });
    if (this.view.gate !== before.gate) this.queue.push({ type: "gate", gate: this.view.gate });

    // Listeners may call back into the engine, so they only hear of finished changes, in order.
    if (this.flushing) return;
    this.flushing = true;
    try {
      for (let event = this.queue.shift(); event; event = this.queue.shift())
        for (const listener of this.listeners) listener(event);
    } finally {
      this.flushing = false;
    }
  }

  private look(): PracticeSnapshot {
    const held = this.isHeldAt(this.shown);
    const gate = this.lookAtGate();
    return {
      status: this.statusNow(held),
      beat: held && gate ? gate.beat : this.beatAt(this.shown),
      gate,
      countIn: this.lookAtCountIn(),
      passes: this.completedPasses,
    };
  }

  private statusNow(held: boolean): PracticeStatus {
    if (this.state !== "active") return this.state;
    if (this.shown < this.entry.pos - EPSILON) return "count-in";
    return held ? "waiting" : "running";
  }

  private lookAtCountIn() {
    const { pos, beat, pulse, pulses } = this.entry;
    if (this.state !== "active" || this.shown >= pos - EPSILON) return null;
    const left = Math.ceil((pos - this.shown - EPSILON) / pulse);
    return { pulse: Math.max(1, pulses - left + 1), of: pulses, to: beat };
  }

  /** The same object as before while nothing about it has changed. */
  private lookAtGate(): Gate | null {
    if (this.current.mode === "listen" || this.state === "finished") return null;
    const found = this.current.mode === "wait" ? this.waitGate() : this.tempoGate();
    if (!found) return null;
    const { moment, done } = found;
    const before = this.view.gate;
    const same =
      before?.notes === moment.notes &&
      before.done.length === done.length &&
      before.done.every((midi, i) => midi === done[i]);
    return same ? before : { beat: moment.beat, notes: moment.notes, done };
  }

  private waitGate(): { moment: Moment; done: number[] } | null {
    const moment = this.gateAt(this.gateIndex);
    if (!moment) return null;
    const time = this.lastSeen - this.latencyMs;
    const done = moment.slots
      .map((slot) => this.presses.get(slot.midi))
      .filter((press): press is Press => press !== undefined && counts(press, time))
      .map((press) => press.midi);
    return { moment, done };
  }

  private tempoGate(): { moment: Moment; done: number[] } | null {
    const { moments } = this.timeline;
    const last = this.looping ? this.openPass + 1 : this.lastPass;
    for (let index = this.openPass; index <= last; index++) {
      const pass = this.passRecord(index);
      for (; pass.moment < moments.length; pass.moment++) {
        const moment = moments[pass.moment];
        if (moment.pos < pass.startPos - EPSILON) continue;
        if (moment.slots.every((slot) => pass.judged.has(slot))) continue;
        const done = moment.slots.filter((slot) => pass.judged.get(slot)).map((slot) => slot.midi);
        return { moment, done };
      }
    }
    return null;
  }
}

/** Whether a key press still counts towards a chord. */
const counts = (press: Press, time: Now) =>
  press.releasedAt === null || time - press.releasedAt <= CHORD_MEMORY_MS;

const withSafeSpeed = (config: PracticeConfig): PracticeConfig => ({
  ...config,
  speed: Math.min(MAX_SPEED, Math.max(MIN_SPEED, config.speed)),
});

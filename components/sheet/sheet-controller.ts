import type { PlayheadReader } from "@/lib/practice/playhead";
import type { Hand, HandSelection, Score, ScoreNote } from "@/lib/score/types";
import type { EngravedSheet } from "./engraving";
import { SYSTEM_GAP } from "./engraving";
import { SheetPointer } from "./sheet-pointer";
import { type HeatLevel, type NoteMark, SystemView } from "./system-view";
import { SheetTimeline, type SheetPosition } from "./timeline";

export interface MeasureRange {
  startMeasure: number;
  endMeasure: number;
}

/** A place on the sheet under the pointer. */
export interface SheetHit {
  system: number;
  slot: number;
  /** Within the system. */
  x: number;
}

const PAD_TOP = 14;
const SCROLL_MS = 520;
/** After the learner scrolls by hand, the sheet stays where they put it for this long. */
const HANDS_OFF_MS = 4000;

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/**
 * Everything on the sheet that moves or changes while playing. React only creates it and passes
 * props on; from there on the playhead drives the DOM directly, without layout reads per frame.
 */
export class SheetController {
  onSelectRange?: (startMeasure: number, endMeasure: number) => void;
  onSeek?: (beat: number) => void;

  private score: Score | null = null;
  private sheet: EngravedSheet | null = null;
  private timeline: SheetTimeline | null = null;
  private tops: number[] = [];
  private left = 0;
  private contentHeight = 0;
  private viewHeight = 0;
  private scrollTop = 0;
  private readonly views = new Map<number, SystemView>();
  private systemOfNote = new Map<string, number>();
  private handOf = new Map<string, Hand>();
  private handOfStaff = new Map<string, Hand>();

  private hands: HandSelection = "both";
  private names: ReadonlyMap<string, string> | null = null;
  private range: MeasureRange | null = null;
  private preview: MeasureRange | null = null;
  private position: SheetPosition | null = null;
  private active = new Set<string>();
  private gate: string[] = [];
  private readonly marks = new Map<string, { mark: NoteMark; measure: number }>();
  private heatLevels = new Map<string, HeatLevel>();
  private hover: SheetHit | null = null;

  private readonly content = document.createElement("div");
  private readonly cursor = document.createElement("div");
  private readonly turnEdge = document.createElement("div");
  private readonly fonts = document.createElement("style");
  private turn: {
    system: number;
    fromSystem: number;
    fromMeasure: number;
    edge: number;
    place: number;
  } | null = null;
  private closingTurn = 0;
  private previewTimeout = 0;
  private animation = 0;
  private scrollGoal: number | null = null;
  private handsOffUntil = 0;
  private readonly unsubscribe: () => void;
  private readonly pointer: SheetPointer;
  private readonly calm = matchMedia("(prefers-reduced-motion: reduce)");

  constructor(
    private readonly scroller: HTMLElement,
    private readonly playhead: PlayheadReader,
  ) {
    this.content.style.position = "relative";
    this.cursor.className = "sheet-cursor";
    this.turnEdge.className = "sheet-turn-edge";
    this.turnEdge.hidden = true;
    scroller.appendChild(this.fonts);
    scroller.appendChild(this.content);
    this.content.appendChild(this.turnEdge);
    this.pointer = new SheetPointer(scroller, this);
    scroller.addEventListener("scroll", this.onScroll, { passive: true });
    scroller.addEventListener("wheel", this.onHandScroll, { passive: true });
    scroller.addEventListener("touchmove", this.onHandScroll, { passive: true });
    this.unsubscribe = playhead.subscribe(this.onPlayhead);
  }

  destroy() {
    this.unsubscribe();
    this.pointer.destroy();
    cancelAnimationFrame(this.animation);
    clearTimeout(this.closingTurn);
    clearTimeout(this.previewTimeout);
    this.scroller.removeEventListener("scroll", this.onScroll);
    this.scroller.removeEventListener("wheel", this.onHandScroll);
    this.scroller.removeEventListener("touchmove", this.onHandScroll);
    this.scroller.replaceChildren();
    this.views.clear();
  }

  /** Puts a new engraving on the page. The same piece at another size keeps its place and marks. */
  show(score: Score, sheet: EngravedSheet, times: ReadonlyMap<string, number>, left: number) {
    const lookingAt =
      score === this.score && performance.now() < this.handsOffUntil
        ? this.firstVisibleMeasure()
        : null;
    // Marks and the prompt may arrive before the first engraving is ready.
    if (this.score && score !== this.score) {
      this.marks.clear();
      this.heatLevels.clear();
      this.gate = [];
      this.preview = null;
    }
    this.cancelTurn();
    this.stopScrolling();
    for (const view of this.views.values()) view.element.remove();
    this.views.clear();
    this.active.clear();
    this.hover = null;
    this.score = score;
    this.sheet = sheet;
    this.left = left;
    this.timeline = new SheetTimeline(score, sheet, times);
    this.fonts.textContent = sheet.fontCss;
    this.systemOfNote = new Map();
    sheet.systems.forEach((system, index) => {
      for (const id of Object.keys(system.heads)) this.systemOfNote.set(id, index);
    });
    this.readHands(score, sheet);
    this.viewHeight = this.scroller.clientHeight;
    this.stack();
    this.position = null;
    this.place(this.playheadBeat());
    if (lookingAt !== null) {
      const system = sheet.systems.findIndex((s) => s.measures.some((m) => m.id === lookingAt));
      if (system >= 0) this.jumpTo(this.restingScroll(system));
    }
    this.syncViews();
  }

  resize() {
    this.viewHeight = this.scroller.clientHeight;
    if (!this.sheet) return;
    this.cancelTurn();
    this.stack();
    if (this.position && performance.now() > this.handsOffUntil)
      this.jumpTo(this.restingScroll(this.position.system));
    this.syncViews();
  }

  setHands(hands: HandSelection) {
    if (hands === this.hands) return;
    this.hands = hands;
    for (const view of this.views.values()) view.fade(this.otherHand, this.handOfStaff);
  }

  /** What to print in the noteheads, by note id, or null to leave them as they are. */
  setNames(names: ReadonlyMap<string, string> | null) {
    this.names = names;
    for (const view of this.views.values()) view.setNames(names);
  }

  setRange(range: MeasureRange | null) {
    this.range = range;
    this.preview = null;
    this.drawRange();
    this.place(this.playheadBeat());
  }

  mark(note: ScoreNote, mark: NoteMark) {
    const known = this.marks.get(note.sourceId);
    // A wrong key nearby says nothing new about a note that already has its verdict.
    if (mark === "wrong-near" && known && known.measure === note.measure && known.mark !== mark)
      return;
    this.marks.set(note.sourceId, { mark, measure: note.measure });
    this.viewOfNote(note.sourceId)?.setMark(note.sourceId, mark);
  }

  clearMarks() {
    for (const id of this.marks.keys()) this.viewOfNote(id)?.setMark(id, null);
    this.marks.clear();
  }

  setGate(notes: ScoreNote[] | null) {
    const before = this.gate;
    this.gate = notes?.map((note) => note.sourceId) ?? [];
    const systems = new Set([...before, ...this.gate].map((id) => this.systemOfNote.get(id)));
    for (const system of systems) if (system !== undefined) this.drawGate(system);
    this.showActive();
  }

  heat(measures: { measure: number; level: HeatLevel }[] | null) {
    this.heatLevels = new Map();
    for (const { measure, level } of measures ?? []) {
      const id = this.score?.measures[measure]?.sourceId;
      if (id) this.heatLevels.set(id, Math.max(level, this.heatLevels.get(id) ?? 0) as HeatLevel);
    }
    for (const index of this.views.keys()) this.drawHeat(index);
  }

  // What the pointer needs to know and do.

  hitTest(clientX: number, clientY: number): SheetHit | null {
    if (!this.sheet) return null;
    const box = this.scroller.getBoundingClientRect();
    const x = clientX - box.left - this.left;
    const y = clientY - box.top + this.scrollTop;
    let system = this.tops.length - 1;
    while (system > 0 && y < this.tops[system] - (SYSTEM_GAP * this.sheet.space) / 2) system--;
    if (this.turn && system === this.turn.fromSystem && x < this.turn.edge)
      system = this.turn.system;
    const { measures } = this.sheet.systems[system];
    let slot = measures.findIndex((measure) => x < measure.right);
    if (slot < 0) slot = measures.length - 1;
    return { system, slot, x };
  }

  seekTo(hit: SheetHit) {
    const measure = this.performedAt(hit);
    if (measure === null || !this.timeline) return;
    this.handsOffUntil = 0;
    this.onSeek?.(this.timeline.beatNear(measure, hit.x));
  }

  rangeBetween(a: SheetHit, b: SheetHit): MeasureRange | null {
    const found = this.timeline?.performedRange(this.measureId(a), this.measureId(b));
    return found ? { startMeasure: found[0], endMeasure: found[1] } : null;
  }

  /** Where the opposite end of the current range is printed, to hold still while one end moves. */
  rangeEnd(edge: "start" | "end"): SheetHit | null {
    if (!this.range) return null;
    const measure = edge === "start" ? this.range.startMeasure : this.range.endMeasure;
    const place = this.timeline?.measures[measure];
    return place ? { system: place.system, slot: place.slot, x: place.left } : null;
  }

  previewRange(range: MeasureRange | null) {
    clearTimeout(this.previewTimeout);
    this.preview = range;
    this.drawRange();
  }

  commitRange() {
    const range = this.preview;
    if (!range) return;
    this.onSelectRange?.(range.startMeasure, range.endMeasure);
    // Stays drawn while the owner takes it over, and goes away if the owner decided otherwise.
    this.previewTimeout = window.setTimeout(() => this.previewRange(null), 250);
  }

  get canSelect() {
    return !!this.onSelectRange;
  }

  setHover(hit: SheetHit | null) {
    if (hit?.system === this.hover?.system && hit?.slot === this.hover?.slot) return;
    if (this.hover) this.views.get(this.hover.system)?.setHover(null);
    this.hover = hit;
    if (!hit) return;
    const measure = this.performedAt(hit);
    const number = measure === null ? "" : `Bar ${this.score!.measures[measure].number}`;
    this.views.get(hit.system)?.setHover(hit.slot, number);
  }

  scrollBy(distance: number) {
    this.onHandScroll();
    this.jumpTo(this.scrollTop + distance);
  }

  // Following the playhead.

  private readonly onPlayhead = () => this.place(this.playheadBeat());

  private playheadBeat() {
    const { beat, moving } = this.playhead;
    // A count-in runs up from before the practised bars; the eye belongs on their first note.
    const start = this.range && this.score?.measures[this.range.startMeasure]?.onset;
    return start && moving ? Math.max(beat, start) : beat;
  }

  private place(beat: number) {
    const { timeline, sheet, score } = this;
    if (!timeline || !sheet || !score) return;
    const position = timeline.at(beat);
    if (!position) return;
    const before = this.position;
    this.position = position;

    if (before?.measure !== position.measure) {
      this.forgetOtherPasses(position.measure);
      if (this.turn && this.turn.fromMeasure !== position.measure) this.finishTurn(position.system);
    }
    if (before?.system !== position.system) this.follow(position.system, before === null);
    else if (this.scrollGoal === null && beat !== this.lastBeat && this.isAway(position.system))
      this.follow(position.system, false);
    this.lastBeat = beat;

    const system = sheet.systems[position.system];
    const top = system.staffTop - sheet.space * 1.6;
    const view = this.mount(position.system);
    view.holdCursor(this.cursor);
    if (before?.system !== position.system)
      this.cursor.style.height = `${system.staffBottom + sheet.space * 1.6 - top}px`;
    this.cursor.style.transform = `translate3d(${position.x}px, ${top}px, 0)`;

    this.prepareNextSystem(beat, position);
    this.showActive(beat);
  }
  private lastBeat = -1;

  private isAway(system: number) {
    return (
      performance.now() > this.handsOffUntil &&
      Math.abs(this.restingScroll(system) - this.scrollTop) > 2
    );
  }

  private follow(system: number, instantly: boolean) {
    if (performance.now() < this.handsOffUntil) return;
    this.scrollTo(this.restingScroll(system), instantly);
  }

  /** The playing system at the top, except near the end, where the page stays full. */
  private restingScroll(system: number) {
    return this.clampScroll(this.tops[system] - PAD_TOP);
  }

  /**
   * In the last bar before a jump of the eye, makes the next system readable without taking away
   * the bar being played: by scrolling when both fit, else by opening it over the played bars.
   */
  private prepareNextSystem(beat: number, position: SheetPosition) {
    const { timeline, sheet, score, turn } = this;
    if (!timeline || !sheet || !score || performance.now() < this.handsOffUntil) return;
    if (turn) return;
    const loops = this.range?.endMeasure === position.measure;
    const nextMeasure = loops ? this.range!.startMeasure : position.measure + 1;
    const next = timeline.measures[nextMeasure];
    const current = timeline.measures[position.measure];
    if (!next || !current || next.system === position.system) return;

    const goal = this.scrollGoal ?? this.scrollTop;
    const space = sheet.space;
    const nextTop = this.tops[next.system] + sheet.systems[next.system].staffTop - space;
    const nextBottom = this.tops[next.system] + sheet.systems[next.system].staffBottom + space;
    if (nextTop >= goal && nextBottom <= goal + this.viewHeight) return;

    const currentTop = this.tops[position.system] + sheet.systems[position.system].staffTop - space;
    if (next.system > position.system && nextBottom - currentTop <= this.viewHeight) {
      this.scrollTo(this.clampScroll(nextBottom - this.viewHeight), false);
      return;
    }

    const { onset, length } = score.measures[position.measure];
    const roomBefore = current.left > sheet.systems[position.system].width * 0.3;
    if (!roomBefore && beat < onset + length / 2) return;
    const edge = roomBefore ? current.left - space * 0.4 : position.x - space * 2;
    this.startTurn(next.system, position, edge);
  }

  private startTurn(system: number, from: SheetPosition, edge: number) {
    this.finishClosingTurn();
    const view = this.mount(system);
    const { systems } = this.sheet!;
    // Staff on staff, so the eye finds the new line at the height it was reading.
    const place = this.tops[from.system] + systems[from.system].staffTop - systems[system].staffTop;
    const shift = place - this.tops[system];
    const backdrop = view.element.querySelector<HTMLElement>(".sheet-backdrop")!;
    const above = Math.max(20, place - this.tops[from.system] + 8);
    const height = above + Math.max(this.viewHeight, this.sheet!.systems[from.system].height) + 40;
    Object.assign(backdrop.style, {
      top: `${-above}px`,
      left: `${-this.left}px`,
      width: `${this.left + this.sheet!.systems[system].width}px`,
      height: `${height}px`,
    });
    const { element } = view;
    const clip = (right: number) => `inset(${-above}px ${right}px ${-height}px ${-this.left}px)`;
    const { width } = this.sheet!.systems[system];
    element.classList.add("sheet-turning");
    element.style.transform = `translateY(${shift}px)`;
    if (!this.calm.matches)
      element.animate([{ clipPath: clip(width) }, { clipPath: clip(width - edge) }], {
        duration: 380,
        easing: "cubic-bezier(.3,0,.2,1)",
      });
    element.style.clipPath = clip(width - edge);
    Object.assign(this.turnEdge.style, {
      left: `${this.left + edge}px`,
      top: `${this.tops[from.system] + this.sheet!.systems[from.system].staffTop - 14}px`,
      height: `${this.sheet!.systems[from.system].staffBottom - this.sheet!.systems[from.system].staffTop + 28}px`,
    });
    this.turnEdge.hidden = false;
    this.turn = { system, fromSystem: from.system, fromMeasure: from.measure, edge, place };
  }

  /** The playhead has moved on: if it went where the turn pointed, the new system stays in place. */
  private finishTurn(arrivedAt: number) {
    const { turn } = this;
    if (!turn) return;
    if (arrivedAt !== turn.system) {
      this.cancelTurn();
      return;
    }
    const onScreenAt = turn.place - this.scrollTop;
    this.turn = null;
    this.turnEdge.hidden = true;
    const { element } = this.mount(turn.system);
    element.style.transform = "";
    this.jumpTo(this.tops[turn.system] - onScreenAt);
    const open = `inset(-60px ${-this.left}px -${this.viewHeight + 40}px ${-this.left}px)`;
    if (!this.calm.matches)
      element.animate([{ clipPath: element.style.clipPath }, { clipPath: open }], {
        duration: 260,
        easing: "ease-out",
      });
    element.style.clipPath = open;
    this.closing = element;
    this.closingTurn = window.setTimeout(() => this.finishClosingTurn(), 280);
  }
  private closing: HTMLElement | null = null;

  private finishClosingTurn() {
    clearTimeout(this.closingTurn);
    if (this.closing) this.settle(this.closing);
    this.closing = null;
  }

  private cancelTurn() {
    this.finishClosingTurn();
    const view = this.turn && this.views.get(this.turn.system);
    if (view) this.settle(view.element);
    this.turn = null;
    this.turnEdge.hidden = true;
  }

  private settle(element: HTMLElement) {
    element.classList.remove("sheet-turning");
    element.style.transform = "";
    element.style.clipPath = "";
  }

  // Scrolling.

  private readonly onHandScroll = () => {
    this.handsOffUntil = performance.now() + HANDS_OFF_MS;
    this.stopScrolling();
    this.cancelTurn();
  };

  private readonly onScroll = () => {
    if (this.scrollGoal !== null) return;
    this.scrollTop = this.scroller.scrollTop;
    this.syncViews();
  };

  private clampScroll(top: number) {
    return Math.max(0, Math.min(top, this.contentHeight - this.viewHeight));
  }

  private stopScrolling() {
    cancelAnimationFrame(this.animation);
    this.scrollGoal = null;
  }

  private jumpTo(top: number) {
    this.stopScrolling();
    this.scrollTop = this.clampScroll(top);
    this.scroller.scrollTop = this.scrollTop;
    this.syncViews();
  }

  private scrollTo(goal: number, instantly: boolean) {
    if (goal === this.scrollGoal || Math.abs(goal - this.scrollTop) < 1) return;
    const far = Math.abs(goal - this.scrollTop) > this.viewHeight * 3;
    if (instantly || far || this.calm.matches) {
      this.jumpTo(goal);
      return;
    }
    cancelAnimationFrame(this.animation);
    this.scrollGoal = goal;
    const from = this.scrollTop;
    const started = performance.now();
    this.syncViews();
    const step = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - started) / SCROLL_MS));
      this.scrollTop = from + (goal - from) * easeInOut(progress);
      this.scroller.scrollTop = this.scrollTop;
      if (progress < 1) this.animation = requestAnimationFrame(step);
      else {
        this.scrollGoal = null;
        this.syncViews();
      }
    };
    this.animation = requestAnimationFrame(step);
  }

  // Systems in the page.

  private stack() {
    const { systems, space } = this.sheet!;
    const gap = SYSTEM_GAP * space;
    const total = systems.reduce((sum, system) => sum + system.height + gap, PAD_TOP * 2 - gap);
    let top = PAD_TOP + Math.max(0, (this.viewHeight - total) / 2);
    this.tops = systems.map((system) => {
      const here = top;
      top += system.height + gap;
      return here;
    });
    this.contentHeight = Math.max(this.viewHeight, total);
    this.content.style.height = `${this.contentHeight}px`;
    for (const [index, view] of this.views) view.element.style.top = `${this.tops[index]}px`;
  }

  /** Keeps the systems near the window in the page and drops the rest. */
  private syncViews() {
    if (!this.sheet) return;
    const goal = this.scrollGoal ?? this.scrollTop;
    const from = Math.min(goal, this.scrollTop) - this.viewHeight * 0.75;
    const to = Math.max(goal, this.scrollTop) + this.viewHeight * 1.75;
    this.sheet.systems.forEach((system, index) => {
      const near = this.tops[index] + system.height > from && this.tops[index] < to;
      if (near) this.mount(index);
      else if (index !== this.position?.system && index !== this.turn?.system) {
        this.views.get(index)?.element.remove();
        this.views.delete(index);
      }
    });
  }

  private mount(index: number): SystemView {
    const known = this.views.get(index);
    if (known) return known;
    const view = new SystemView(this.sheet!.systems[index], this.sheet!.space, this.handOf);
    this.views.set(index, view);
    view.element.style.left = `${this.left}px`;
    view.element.style.top = `${this.tops[index]}px`;
    view.setNames(this.names);
    if (this.otherHand) view.fade(this.otherHand, this.handOfStaff);
    for (const id of this.active) view.setActive(id, true);
    for (const [id, { mark }] of this.marks) view.setMark(id, mark);
    this.drawGate(index);
    this.drawHeat(index);
    this.drawRange(index);
    this.content.appendChild(view.element);
    return view;
  }

  private firstVisibleMeasure() {
    const system = this.tops.findIndex((top) => top + PAD_TOP >= this.scrollTop);
    return this.sheet?.systems[Math.max(0, system)]?.measures[0]?.id ?? null;
  }

  // Drawing state onto systems.

  private get otherHand(): Hand | null {
    return this.hands === "both" ? null : this.hands === "right" ? "left" : "right";
  }

  private readHands(score: Score, sheet: EngravedSheet) {
    this.handOf = new Map();
    for (const { sourceId, tiedIds, hand } of score.notes)
      for (const id of [sourceId, ...tiedIds]) this.handOf.set(id, hand);
    // Rests and empty bars have no hand of their own: they follow the notes of their staff.
    const votes = new Map<string, number>();
    for (const system of sheet.systems)
      for (const [id, staff] of Object.entries(system.staffOf))
        if (this.handOf.has(id))
          votes.set(staff, (votes.get(staff) ?? 0) + (this.handOf.get(id) === "right" ? 1 : -1));
    this.handOfStaff = new Map(
      [...votes].map(([staff, balance]) => [staff, balance >= 0 ? "right" : "left"]),
    );
  }

  private viewOfNote(id: string) {
    return this.views.get(this.systemOfNote.get(id) ?? -1);
  }

  private showActive(beat = this.playheadBeat()) {
    if (!this.score) return;
    const gate = this.gate.join();
    const next = new Set(this.gate);
    for (const note of this.sounding(beat)) {
      next.add(note.sourceId);
      for (const id of note.tiedIds) next.add(id);
    }
    if (gate === "" && next.size === 0 && this.active.size === 0) return;
    for (const id of this.active) if (!next.has(id)) this.viewOfNote(id)?.setActive(id, false);
    for (const id of next) if (!this.active.has(id)) this.viewOfNote(id)?.setActive(id, true);
    this.active = next;
  }

  private readonly soundingCache = {
    score: null as Score | null,
    from: 0,
    to: 0,
    notes: [] as ScoreNote[],
  };

  /** Notes sounding at a beat. The answer only changes at an onset or an end, so it is kept. */
  private sounding(beat: number): ScoreNote[] {
    const cache = this.soundingCache;
    if (cache.score === this.score && beat >= cache.from && beat < cache.to) return cache.notes;
    let [from, to] = [-Infinity, Infinity];
    const notes: ScoreNote[] = [];
    for (const note of this.score!.notes) {
      const end = note.onset + note.duration;
      if (note.onset <= beat) from = Math.max(from, note.onset);
      else to = Math.min(to, note.onset);
      if (end <= beat) from = Math.max(from, end);
      else to = Math.min(to, end);
      if (note.onset <= beat && end > beat) notes.push(note);
      if (note.onset > beat) break;
    }
    Object.assign(cache, { score: this.score, from, to, notes });
    return notes;
  }

  /** A repeated bar starts clean the next time round. */
  private forgetOtherPasses(measure: number) {
    const { sourceId, onset, length } = this.score!.measures[measure];
    if (this.score!.measures.filter((other) => other.sourceId === sourceId).length < 2) return;
    for (const note of this.score!.notes) {
      if (note.onset >= onset + length) break;
      if (note.measure !== measure) continue;
      const known = this.marks.get(note.sourceId);
      if (!known || known.measure === measure) continue;
      this.marks.delete(note.sourceId);
      this.viewOfNote(note.sourceId)?.setMark(note.sourceId, null);
    }
  }

  private drawGate(index: number) {
    this.views.get(index)?.setGate(this.gate.filter((id) => this.systemOfNote.get(id) === index));
  }

  private drawHeat(index: number) {
    const { measures } = this.sheet!.systems[index];
    this.views.get(index)?.setHeat(measures.map(({ id }) => this.heatLevels.get(id) ?? 0));
  }

  private drawRange(only?: number) {
    if (!this.score || !this.sheet) return;
    const range = this.preview ?? this.range;
    const ids =
      range &&
      new Set(
        this.score.measures.slice(range.startMeasure, range.endMeasure + 1).map((m) => m.sourceId),
      );
    const [first, last] = range
      ? [
          this.score.measures[range.startMeasure]?.sourceId,
          this.score.measures[range.endMeasure]?.sourceId,
        ]
      : [];
    for (const [index, view] of this.views) {
      if (only !== undefined && index !== only) continue;
      const { measures } = view.system;
      view.setRange(ids && measures.map(({ id }) => ids.has(id)));
      if (!this.canSelect) continue;
      view.setHandles(
        measures.flatMap(({ id }, slot) => [
          ...(id === first ? [{ slot, edge: "start" as const }] : []),
          ...(id === last ? [{ slot, edge: "end" as const }] : []),
        ]),
      );
    }
  }

  private measureId(hit: SheetHit) {
    return this.sheet!.systems[hit.system].measures[hit.slot].id;
  }

  private performedAt(hit: SheetHit) {
    return (
      this.timeline?.performedMeasure(this.measureId(hit), this.position?.measure ?? 0) ?? null
    );
  }
}

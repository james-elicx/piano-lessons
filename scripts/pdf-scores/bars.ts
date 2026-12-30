// Reads the bars of a page: which notes, how long, and when. Print does not say when a note
// starts, so that is worked out from the lengths: something new starts when something ends.
import { type Layout, type Mark, type System, systemOf, Unreadable, type Words } from "./layout.ts";
import type { Rule, Staff } from "./staves.ts";

export type Clef = "G" | "F" | "C";

export interface Note {
  step: string;
  octave: number;
  alter: number;
  /** The sign printed in front of it. */
  accidental?: "sharp" | "flat" | "natural" | "double-sharp" | "flat-flat";
  finger?: number;
  tieStart?: true;
  tieStop?: true;
  /** Where its head is, for ties and fingers. */
  head: Mark;
  /** Lines and spaces up from middle C. */
  line: number;
}

export interface Event {
  staff: number;
  /** Lined up with what sounds at the same time. */
  x: number;
  /** In quarter notes, dots and triplets included. */
  length: number;
  kind: "whole" | "half" | "quarter" | "eighth" | "16th" | "32nd";
  dots: number;
  /** Empty for a rest. */
  notes: Note[];
  stem: "up" | "down" | null;
  /** Notes under the same beam share a number. */
  beam: number | null;
  /** Its place in a group of three. */
  triplet: "start" | "middle" | "stop" | null;
  /** A rest for the whole bar, however long that is. */
  fullBar: boolean;
  onset: number;
  voice: number;
  /** Sounds an octave higher than printed, or lower. */
  octave: 1 | -1 | 0;
  /** Where the sign for that begins and ends. */
  octaveStart?: true;
  octaveStop?: true;
  /** Small, before the note it leads to, and without a length of its own. */
  grace?: true;
}

export interface Bar {
  events: Event[];
  /** In quarter notes. */
  length: number;
  clefs: (Clef | null)[];
  /** Clefs that change inside the bar. */
  clefChanges: { staff: number; onset: number; clef: Clef }[];
  fifths: number | null;
  time: { beats: number; beatType: number } | null;
  newSystem: boolean;
  repeatStart: boolean;
  repeatEnd: boolean;
  finalLine: boolean;
  endingStart: string | null;
  endingStop: string | null;
  words: { text: string; onset: number }[];
  segno: boolean;
  coda: boolean;
  /** Why the bar may be wrong. */
  problem: string | null;
}

/** What carries on from one system to the next. */
export interface Running {
  fifths: number;
  time: { beats: number; beatType: number } | null;
  clefs: Clef[];
  beams: number;
  /** What the bars so far say: a sign can stand before a repeat sign, in no bar at all. */
  written: { fifths: number; time: string; clefs: (Clef | undefined)[] };
}

const KINDS = ["quarter", "eighth", "16th", "32nd"] as const;
const LENGTHS = { whole: 4, half: 2, quarter: 1, eighth: 0.5, "16th": 0.25, "32nd": 0.125 };
const STEPS = "CDEFGAB";
/** The line or space, up from middle C, of the bottom line of the staff. */
const BOTTOM: Record<Clef, number> = { G: 2, F: -10, C: -4 };
const NEAR = 1e-6;
const TASTE = 0.001;
/** A 32nd in a triplet. */
const SHORTEST = 1 / 12;
/** The least a bar that does not add up costs. A bar of rests in one hand costs less. */
const WRONG = 0.02;
/** A bar that both hands leave at the same time costs less than this, however short it is. */
const SHORT = 0.6;

export function readSystem(layout: Layout, system: System, running: Running): Bar[] {
  const { space } = system;
  const { x0, x1 } = system.staves[0];
  /** Dots of repeat signs. */
  const signs = new Set<Mark>();
  const lines = barLines(layout, system, signs);
  const inside = lines.filter((line) => line.x0 > x0 + space);
  const bars: Bar[] = [];
  let from = lines.find((line) => line.x0 <= x0 + space)?.x1 ?? x0;
  let opening = lines.find((line) => line.x0 <= x0 + space) ?? null;
  const ends = [...inside];
  // The last bar line can be missing when the bar goes on in the next system.
  if (x1 - (ends.at(-1)?.x1 ?? x0) > 4 * space)
    ends.push({ x0: x1, x1, start: false, end: false, final: false });
  // A repeat sign can follow the clef and key: what stands before it is no bar, but was read.
  for (const end of ends) {
    const bar = readBar(layout, system, running, from, end.x0, end === ends[0], signs);
    if (bar) {
      bar.repeatStart ||= opening?.start ?? false;
      bar.repeatEnd = end.end;
      bar.finalLine = end.final;
      bars.push(bar);
    }
    from = end.x1;
    opening = end;
  }
  if (bars.length) bars[0].newSystem = true;
  setOctaves(layout, system, bars);
  setSigns(layout, system, bars, ends, x0);
  readEndings(layout, system, bars, ends, x0);
  return bars;
}

interface BarLine {
  x0: number;
  x1: number;
  /** Repeat signs to its right and to its left. */
  start: boolean;
  end: boolean;
  final: boolean;
}

function barLines(layout: Layout, { staves, space }: System, signs: Set<Mark>): BarLine[] {
  const crosses = (rule: Rule, staff: Staff) =>
    rule.y0 < staff.top + 0.3 * space && rule.y1 > staff.bottom - 0.3 * space;
  const exact = (rule: Rule) =>
    staves.some((staff) => Math.abs(rule.y0 - staff.top) < 0.3 * space) &&
    staves.some((staff) => Math.abs(rule.y1 - staff.bottom) < 0.3 * space);
  const whole = [...layout.down, ...inPieces(layout.down)].filter(
    (rule) => exact(rule) && rule.x0 > staves[0].x0 - space && rule.x1 < staves[0].x1 + space,
  );
  const xs = whole
    .filter((rule) =>
      staves.every((staff) =>
        whole.some((other) => Math.abs(other.x0 - rule.x0) < 0.3 * space && crosses(other, staff)),
      ),
    )
    .map((rule) => ({
      x0: rule.x0 - (rule.x0 === rule.x1 ? rule.thickness / 2 : 0),
      x1: rule.x1 + (rule.x0 === rule.x1 ? rule.thickness / 2 : 0),
      thick: rule.thickness > 0.3 * space,
    }))
    .sort((a, b) => a.x0 - b.x0);
  const groups: { x0: number; x1: number; thick: boolean }[] = [];
  for (const line of xs) {
    const last = groups.at(-1);
    if (last && line.x0 - last.x1 < 1.1 * space) {
      last.x1 = Math.max(last.x1, line.x1);
      last.thick ||= line.thick;
    } else groups.push({ ...line });
  }
  return groups.map((group) => {
    const dots = (from: number, to: number) => {
      const found = layout.marks.filter(({ name, x }) => name === "dot" && x > from && x < to);
      const pairs = staves.flatMap((staff) =>
        [1.5, 2.5].map((n) =>
          found.find(({ y }) => Math.abs(y - staff.top - n * space) < 0.3 * space),
        ),
      );
      if (!pairs.every((dot) => dot)) return false;
      for (const dot of pairs) signs.add(dot!);
      return true;
    };
    return {
      ...group,
      start: dots(group.x1, group.x1 + 1.5 * space),
      end: dots(group.x0 - 1.5 * space, group.x0),
      final: group.thick,
    };
  });
}

/** MuseScore draws a bar line from staff to staff, each piece beginning where the last one ends. */
function inPieces(down: readonly Rule[]): Rule[] {
  const joined: Rule[] = [];
  for (const rule of [...down].sort((a, b) => a.y0 - b.y0)) {
    const above = joined.find(
      (other) =>
        Math.abs(other.x0 - rule.x0) < 0.1 &&
        Math.abs(other.thickness - rule.thickness) < 0.1 &&
        Math.abs(other.y1 - rule.y0) < 0.5,
    );
    if (above) above.y1 = rule.y1;
    else joined.push({ ...rule });
  }
  return joined.filter(
    (rule) => !down.some(({ y0, y1, x0 }) => x0 === rule.x0 && y0 === rule.y0 && y1 === rule.y1),
  );
}

function readBar(
  layout: Layout,
  system: System,
  running: Running,
  from: number,
  to: number,
  first: boolean,
  signs: ReadonlySet<Mark>,
): Bar | null {
  const { staves, space } = system;
  const everyStaff = layout.systems.flatMap((other) => other.staves);
  const reach = staves.map((staff) => {
    const above = everyStaff.filter(({ bottom }) => bottom < staff.top).map(({ bottom }) => bottom);
    const below = everyStaff.filter(({ top }) => top > staff.bottom).map(({ top }) => top);
    return {
      top: Math.max(staff.top - 9 * space, (Math.max(...above) + staff.top) / 2),
      bottom: Math.min(staff.bottom + 9 * space, (Math.min(...below) + staff.bottom) / 2),
    };
  });
  const here = layout.marks.filter((mark) => !signs.has(mark) && within(mark));
  function within({ x, y }: Mark) {
    return (
      x > from - 0.2 * space && x < to + 0.2 * space && y > reach[0].top && y < reach.at(-1)!.bottom
    );
  }
  const on = (i: number) =>
    here.filter(({ y }) => y > reach[i].top && y < reach[i].bottom).sort((a, b) => a.x - b.x);
  const bar: Bar = {
    events: [],
    length: 0,
    clefs: staves.map(() => null),
    clefChanges: [],
    fifths: null,
    time: null,
    newSystem: false,
    repeatStart: false,
    repeatEnd: false,
    finalLine: false,
    endingStart: null,
    endingStop: null,
    words: [],
    segno: false,
    coda: false,
    problem: null,
  };
  const used = new Set<Mark>();
  const heads = here.filter(({ name }) => name.startsWith("head"));
  const firstSound = Math.min(
    ...heads.map(({ x0 }) => x0),
    ...here.filter(({ name }) => name.startsWith("rest")).map(({ x0 }) => x0),
  );

  // Clefs that stand before the first note count for the whole bar.
  const changes: { staff: number; x: number; clef: Clef }[] = [];
  staves.forEach((staff, i) => {
    for (const mark of on(i)) {
      if (!mark.name.startsWith("clef") || Math.abs(mark.y - middleOf(staff)) > 3 * space) continue;
      const clef = mark.name.at(-1)!.toUpperCase() as Clef;
      if (mark.x < firstSound) {
        running.clefs[i] = clef;
      } else changes.push({ staff: i, x: mark.x, clef });
    }
    running.clefs[i] ??= i ? "F" : "G";
  });

  const fifths = staves.map((staff, i) =>
    keyAt(on(i), staff, running.clefs[i], space, first, used),
  );
  if (fifths.every((count) => count === fifths[0]) && (fifths[0] !== 0 || first)) {
    running.fifths = fifths[0];
  } else {
    if (first || fifths.every((count) => count !== 0))
      bar.problem = "The hands are in different keys";
    used.clear();
  }
  const cancelled = staves.every((_, i) => cancels(on(i), firstSound, heads, space, used));
  if (cancelled && !first && fifths[0] === 0 && running.fifths) {
    running.fifths = 0;
  }

  const time = timeAt(on(0), staves[0], space, firstSound, used);
  if (time) {
    staves.slice(1).forEach((staff, i) => timeAt(on(i + 1), staff, space, firstSound, used));
    running.time = time;
  }

  /** Signs and flags that belong to a note. */
  const spent = new Set<object>();
  staves.forEach((staff, i) => {
    const clefAt = (x: number) =>
      changes.filter((change) => change.staff === i && change.x < x).at(-1)?.clef ??
      running.clefs[i];
    bar.events.push(...eventsOf(layout, on(i), staff, i, space, clefAt, running, used, spent));
  });
  if (!bar.events.length) return null;
  const { written } = running;
  if (written.fifths !== running.fifths) bar.fifths = running.fifths;
  if (running.time && written.time !== `${running.time.beats}/${running.time.beatType}`)
    bar.time = running.time;
  bar.clefs = running.clefs.map((clef, i) => (written.clefs[i] === clef ? null : clef));
  spell(bar, running.fifths);

  const meter = running.time ? (running.time.beats * 4) / running.time.beatType : null;
  setTimes(bar, meter, space, layout);
  const graces = bar.events.filter(({ grace }) => grace);
  for (const grace of graces) {
    const main = bar.events
      .filter(({ staff, notes, x }) => staff === grace.staff && notes.length && x > grace.x)
      .find((event) => !event.grace);
    if (main) grace.onset = main.onset;
    else bar.events.splice(bar.events.indexOf(grace), 1);
  }
  for (const { staff, x, clef } of changes) {
    const next = bar.events
      .filter((event) => event.staff === staff && event.x > x)
      .sort((a, b) => a.onset - b.onset)[0];
    bar.clefChanges.push({ staff, clef, onset: next?.onset ?? bar.length });
    running.clefs[staff] = clef;
  }
  running.written = {
    fifths: running.fifths,
    time: running.time ? `${running.time.beats}/${running.time.beatType}` : "",
    clefs: [...running.clefs],
  };
  const onStaff = ({ y }: Mark) =>
    staves.some((staff) => y > staff.top - 3 * space && y < staff.bottom + 3 * space);
  const over = here.filter(
    (mark) =>
      /^(sharp|flat|natural|double-sharp|flat-flat|flag-\d+)$/.test(mark.name) &&
      onStaff(mark) &&
      !used.has(mark) &&
      !spent.has(mark),
  );
  if (over.length) bar.problem ??= `A ${over[0].name} without a note`;
  if (spent.has(MISSED_BEAM)) bar.problem ??= "A beam that is not at the end of its stem";
  setVoices(bar, staves.length);
  for (const grace of graces)
    grace.voice =
      bar.events.find(
        ({ grace: small, staff, onset, notes }) =>
          !small && staff === grace.staff && onset === grace.onset && notes.length,
      )?.voice ?? grace.voice;
  setFingers(layout, system, bar, from, to);
  return bar;
}

/** The signs to jump to. They stand over the bar line their bar begins with, high over the staff. */
function setSigns(
  layout: Layout,
  system: System,
  bars: readonly Bar[],
  ends: readonly BarLine[],
  left: number,
) {
  const starts = startsOf(bars, ends, left);
  for (const mark of layout.marks) {
    if (mark.name !== "segno" && mark.name !== "coda") continue;
    const below = layout.systems
      .filter(({ staves }) => staves[0].top > mark.y)
      .sort((a, b) => a.staves[0].top - b.staves[0].top)[0];
    if ((below ?? layout.systems.at(-1)) !== system) continue;
    const at = starts.findLastIndex((start) => mark.x > start - 2 * system.space);
    const bar = bars[Math.min(Math.max(at, 0), bars.length - 1)];
    if (bar) bar[mark.name] = true;
  }
}

/** Where each bar begins. A part of the system before the first bar line can be no bar at all. */
function startsOf(bars: readonly Bar[], ends: readonly BarLine[], left: number): number[] {
  const skipped = ends.length - bars.length;
  return [skipped > 0 ? ends[skipped - 1].x1 : left, ...ends.slice(skipped).map(({ x1 }) => x1)];
}

/** "8va" with a line to its right: over a staff an octave up, under one an octave down. */
function setOctaves(layout: Layout, { staves, space }: System, bars: readonly Bar[]) {
  for (const sign of layout.marks.filter(({ name }) => name === "octave")) {
    const above = staves[0].top - sign.y;
    const below = sign.y - staves.at(-1)!.bottom;
    if (Math.max(above, below) < 0 || Math.max(above, below) > 7.5 * space) continue;
    const up = above > 0;
    const staff = up ? 0 : staves.length - 1;
    const end = octaveEnd(layout, sign, space);
    if (end === null) throw new Unreadable("An octave sign without a line");
    const events = bars
      .flatMap((bar) => [...bar.events].sort((a, b) => a.onset - b.onset))
      .filter(
        (event) =>
          event.staff === staff &&
          event.notes.length &&
          event.x > sign.x0 - 1.5 * space &&
          event.x < end,
      );
    if (!events.length) continue;
    for (const event of events) {
      event.octave = up ? 1 : -1;
      for (const note of event.notes) note.octave += event.octave;
    }
    events[0].octaveStart = true;
    events.at(-1)!.octaveStop = true;
  }
}

function octaveEnd(layout: Layout, sign: Mark, space: number): number | null {
  const dashes = layout.across.filter(
    ({ x0, y0, y1 }) => x0 > sign.x && y0 > sign.y0 - 0.6 * space && y1 < sign.y1 + 0.6 * space,
  );
  let end = sign.x1;
  for (const { x0, x1 } of dashes.sort((a, b) => a.x0 - b.x0))
    if (x0 < end + 2 * space) end = Math.max(end, x1);
  return end > sign.x1 + 0.4 * space ? end : null;
}

const middleOf = (staff: Staff) => (staff.top + staff.bottom) / 2;

const lineAt = (y: number, staff: Staff, clef: Clef) =>
  BOTTOM[clef] + Math.round((staff.bottom - y) / (staff.space / 2));

/** The point of a sign that says which line it is for: in a flat, the middle of its round part. */
const pointOf = (mark: Mark, space: number) =>
  mark.name === "flat" || mark.name === "flat-flat" ? mark.y + 0.57 * space : mark.y;

const SHARPS = [3, 0, 4, 1, 5, 2, 6]; // F C G D A E B
const FLATS = [6, 2, 5, 1, 4, 0, 3];

/** The key signature right after the clef or the bar line. Marks its signs as used. */
function keyAt(
  marks: readonly Mark[],
  staff: Staff,
  clef: Clef,
  space: number,
  first: boolean,
  used: Set<Mark>,
): number {
  const signs = marks.filter(({ name }) => name === "sharp" || name === "flat");
  const clefMark = marks.find(({ name }) => name.startsWith("clef"));
  let edge = first && clefMark ? clefMark.x1 : -Infinity;
  let count = 0;
  const name = signs.find(({ x }) => x > edge)?.name;
  const order = name === "flat" ? FLATS : SHARPS;
  const found: Mark[] = [];
  for (const sign of signs) {
    if (sign.x < edge) continue;
    if (sign.name !== name || count > 6) break;
    if (found.length && sign.x0 - edge > 1.1 * space) break;
    if (!found.length && first && clefMark && sign.x0 - edge > 2.6 * space) break;
    const line = lineAt(pointOf(sign, space), staff, clef);
    if (((line % 7) + 7) % 7 !== order[count]) break;
    if (sign.y0 < staff.top - 3 * space || sign.y1 > staff.bottom + 3 * space) break;
    // A sign close to a note on the same line belongs to the note.
    const note = marks.some(
      (mark) =>
        mark.name.startsWith("head") &&
        mark.x0 > sign.x &&
        mark.x0 - sign.x1 < (first ? 0.9 : 1.6) * space &&
        Math.abs(mark.y - pointOf(sign, space)) < 0.4 * space,
    );
    if (note) break;
    found.push(sign);
    edge = sign.x1;
    count++;
  }
  for (const sign of found) used.add(sign);
  return name === "flat" ? -count : count;
}

/** Naturals that end a key: more than one, or one without a note. */
function cancels(
  marks: readonly Mark[],
  firstSound: number,
  heads: readonly Mark[],
  space: number,
  used: Set<Mark>,
): boolean {
  const signs = marks.filter(
    (sign) =>
      sign.name === "natural" &&
      sign.x < firstSound &&
      !heads.some(
        (head) =>
          head.x0 > sign.x && head.x0 - sign.x1 < space && Math.abs(head.y - sign.y) < 0.4 * space,
      ),
  );
  for (const sign of signs) used.add(sign);
  return signs.length > 0;
}

function timeAt(
  marks: readonly Mark[],
  staff: Staff,
  space: number,
  before: number,
  used: Set<Mark>,
) {
  const early = marks.filter(({ x }) => x < before);
  const sign = early.find(({ name }) => name === "time-c" || name === "time-cut");
  if (sign) {
    used.add(sign);
    return sign.name === "time-c" ? { beats: 4, beatType: 4 } : { beats: 2, beatType: 2 };
  }
  const row = (n: number) => {
    const digits = early.filter(
      (mark) =>
        digitOf(mark) !== null &&
        mark.y1 - mark.y0 > 1.4 * space &&
        Math.abs(mark.y - staff.top - n * space) < 0.5 * space,
    );
    for (const digit of digits) used.add(digit);
    return Number(digits.map(digitOf).join(""));
  };
  const beats = row(1);
  const beatType = row(3);
  return beats && beatType ? { beats, beatType } : null;
}

export const digitOf = ({ name }: Mark) => /^digit-(\d)$/.exec(name)?.[1] ?? null;

const MISSED_BEAM = {};

function eventsOf(
  layout: Layout,
  marks: readonly Mark[],
  staff: Staff,
  index: number,
  space: number,
  clefAt: (x: number) => Clef,
  running: Running,
  used: ReadonlySet<Mark>,
  spent: Set<object>,
): Event[] {
  const heads = marks.filter(({ name }) => /^head-(black|half|whole)$/.test(name));
  const event = (part: Partial<Event> & Pick<Event, "x" | "kind">): Event => ({
    staff: index,
    length: 0,
    dots: 0,
    notes: [],
    stem: null,
    beam: null,
    triplet: null,
    fullBar: false,
    onset: -1,
    voice: 1,
    octave: 0,
    ...part,
  });
  const events: Event[] = [];
  const noteOf = (head: Mark): Note => {
    const line = lineAt(head.y, staff, clefAt(head.x));
    const sign = marks
      .filter(
        (mark) =>
          /^(sharp|flat|natural|double-sharp|flat-flat)$/.test(mark.name) &&
          !used.has(mark) &&
          mark.x < head.x0 &&
          head.x0 - mark.x1 < 2.6 * space &&
          Math.abs(pointOf(mark, space) - head.y) < 0.4 * space,
      )
      .at(-1);
    // The sign belongs to the first head after it.
    const between =
      sign &&
      heads.some(
        (other) =>
          other !== head &&
          other.x0 > sign.x &&
          other.x1 < head.x0 + 0.1 * space &&
          Math.abs(other.y - head.y) < 0.4 * space,
      );
    if (sign && !between) spent.add(sign);
    return {
      step: STEPS[((line % 7) + 7) % 7],
      octave: 4 + Math.floor(line / 7),
      alter: 0,
      ...(sign && !between ? { accidental: sign.name as Note["accidental"] } : {}),
      head,
      line,
    };
  };

  const stems = layout.down
    .filter(({ x0, y0, y1, thickness }) => {
      const near = heads.some((head) => x0 > head.x0 - space && x0 < head.x1 + space);
      return near && y1 - y0 > 1.6 * space && thickness < 0.5 * space;
    })
    .map((rule) => {
      const x = (rule.x0 + rule.x1) / 2;
      const own = heads.filter(
        (head) =>
          head.name !== "head-whole" &&
          (Math.abs(x - head.x0) < 0.3 * space || Math.abs(x - head.x1) < 0.3 * space) &&
          head.y > rule.y0 - 0.6 * space &&
          head.y < rule.y1 + 0.6 * space,
      );
      return { ...rule, x, own };
    })
    .filter(({ own }) => own.length);
  const taken = new Set<Mark>();
  for (const stem of stems) {
    const ys = stem.own.map(({ y }) => y);
    const above = Math.min(...ys) - stem.y0;
    const below = stem.y1 - Math.max(...ys);
    const up = above > below;
    // A stem goes up on the right of its note and down on the left of it.
    const own = stem.own.filter(
      (head) => stem.own.length > 1 || Math.abs(stem.x - (up ? head.x1 : head.x0)) < 0.35 * space,
    );
    if (!own.length) continue;
    // A bar line or the stem of another voice passes, but ends elsewhere.
    if (above > space && below > space) continue;
    const tip = up ? stem.y0 : stem.y1;
    const inward = up ? 1 : -1;
    const beams = layout.beams.filter((beam) => {
      if (stem.x < beam.x0 - 0.25 * space || stem.x > beam.x1 + 0.25 * space) return false;
      const depth = (beam.at(stem.x) - tip) * inward;
      return depth > -0.7 * space && depth < Math.max(0.7 * space, (up ? above : below) - space);
    });
    const flag = marks.find(
      ({ name, x0, y0, y1 }) =>
        name.startsWith("flag") &&
        Math.abs(x0 - stem.x) < 0.4 * space &&
        (up ? Math.abs(y0 - tip) : Math.abs(y1 - tip)) < space,
    );
    if (flag) spent.add(flag);
    const crossing = layout.beams.some(
      (beam) =>
        !beams.includes(beam) &&
        stem.x > beam.x0 - 0.25 * space &&
        stem.x < beam.x1 + 0.25 * space &&
        beam.at(stem.x) > stem.y0 - 0.5 * space &&
        beam.at(stem.x) < stem.y1 + 0.5 * space,
    );
    if (crossing) spent.add(MISSED_BEAM);
    const flags = flag ? Math.log2(Number(flag.name.slice(5)) / 4) : 0;
    const black = own.some(({ name }) => name === "head-black");
    const kind = black ? KINDS[Math.min(3, Math.max(beams.length, flags))] : "half";
    for (const head of own) taken.add(head);
    events.push(
      event({
        x: columnOf(own, up),
        kind,
        dots: dotsOf(own, marks, space),
        notes: own.map(noteOf),
        stem: up ? "up" : "down",
        beam: black && beams.length ? beamGroup(layout, beams, running) : null,
      }),
    );
  }
  const loose = heads.filter((head) => !taken.has(head));
  const wholes = loose.filter(({ name }) => name === "head-whole");
  if (wholes.length < loose.length)
    throw new Unreadable(`${loose.length - wholes.length} notes without a stem`);
  while (wholes.length) {
    const head = wholes[0];
    const chord = wholes.filter(({ x }) => Math.abs(x - head.x) < 1.9 * space);
    for (const other of chord) wholes.splice(wholes.indexOf(other), 1);
    events.push(
      event({
        x: Math.min(...chord.map(({ x0 }) => x0)),
        kind: "whole",
        dots: dotsOf(chord, marks, space),
        notes: chord.map(noteOf),
      }),
    );
  }
  for (const mark of marks) {
    if (!mark.name.startsWith("rest")) continue;
    if (mark.y < staff.top - 3 * space || mark.y > staff.bottom + 3 * space) continue;
    let kind: Event["kind"];
    if (mark.name === "rest-bar") {
      // It hangs from a line when it is whole and lies on one when it is a half.
      const lines = [-1, 0, 1, 2, 3, 4, 5].map((n) => staff.top + n * space);
      const gap = (y: number) => Math.min(...lines.map((line) => Math.abs(line - y)));
      kind = gap(mark.y0) < gap(mark.y1) ? "whole" : "half";
    } else
      kind = ({ "4": "quarter", "8": "eighth", "16": "16th" } as const)[
        mark.name.slice(5) as "4" | "8" | "16"
      ];
    if (!kind) throw new Unreadable(`Unknown rest ${mark.name}`);
    events.push(
      event({ x: mark.x0, kind, dots: dotsOf([mark], marks, space), fullBar: kind === "whole" }),
    );
  }
  for (const head of marks.filter(({ name }) => name === "grace"))
    events.push(
      event({ x: head.x0, kind: "eighth", notes: [noteOf(head)], stem: "up", grace: true }),
    );
  for (const each of events)
    if (!each.grace) each.length = LENGTHS[each.kind] * (2 - 0.5 ** each.dots);
  return events.sort((a, b) => a.x - b.x);
}

/** The heads of a chord with a second stand on both sides of the stem: the usual side counts. */
function columnOf(heads: readonly Mark[], up: boolean): number {
  const xs = heads.map(({ x0 }) => x0);
  return up ? Math.min(...xs) : Math.max(...xs);
}

function dotsOf(heads: readonly Mark[], marks: readonly Mark[], space: number): number {
  const own = marks.filter(
    (mark) =>
      mark.name === "dot" &&
      heads.includes(ownerOf(mark, marks, space)!) &&
      !isStaccato(mark, marks, space),
  );
  const columns: number[] = [];
  for (const { x } of own)
    if (!columns.some((other) => Math.abs(other - x) < 0.3 * space)) columns.push(x);
  return Math.min(2, columns.length);
}

/** A dot right over or under a note makes it short. */
const isStaccato = (dot: Mark, marks: readonly Mark[], space: number) =>
  marks.some(
    ({ name, x, y }) =>
      name.startsWith("head") &&
      Math.abs(x - dot.x) < 0.35 * space &&
      Math.abs(y - dot.y) > 0.8 * space &&
      Math.abs(y - dot.y) < 3 * space,
  );

/** The note or rest a dot makes longer: the last one before it at its height. */
function ownerOf(dot: Mark, marks: readonly Mark[], space: number): Mark | null {
  let best: Mark | null = null;
  let least = Infinity;
  for (const mark of marks) {
    if (!/^(head|rest)/.test(mark.name)) continue;
    const right = dot.x - mark.x1;
    const off = Math.abs(dot.y - mark.y) / space;
    if (right < 0 || right > 2.4 * space || off > 0.75) continue;
    const score = right / space + 2 * off;
    if (score < least) [best, least] = [mark, score];
  }
  return best;
}

const beamNumbers = new WeakMap<object, number>();

function beamGroup(layout: Layout, beams: Layout["beams"], running: Running): number {
  // Second beams can be short: the longest one holds the group together.
  const main = beams.reduce((a, b) => (b.x1 - b.x0 > a.x1 - a.x0 ? b : a));
  let number = beamNumbers.get(main);
  if (!number) {
    number = ++running.beams;
    beamNumbers.set(main, number);
  }
  return number;
}

const ALTER = { sharp: 1, flat: -1, natural: 0, "double-sharp": 2, "flat-flat": -2 };

export const keyAlter = (step: string, fifths: number) => {
  const order = (fifths > 0 ? SHARPS : FLATS).slice(0, Math.abs(fifths));
  return order.includes(STEPS.indexOf(step)) ? Math.sign(fifths) : 0;
};

/** A sign counts until the end of the bar, for its own line only. */
function spell(bar: Bar, fifths: number) {
  const now = new Map<string, number>();
  const notes = bar.events
    .flatMap((event) => event.notes.map((note) => ({ note, staff: event.staff })))
    .sort((a, b) => a.note.head.x - b.note.head.x);
  for (const { note, staff } of notes) {
    const key = `${staff}${note.step}${note.octave}`;
    if (note.accidental) now.set(key, ALTER[note.accidental]);
    note.alter = now.get(key) ?? keyAlter(note.step, fifths);
  }
}

/** Gives every note its start. */
function setTimes(bar: Bar, meter: number | null, space: number, layout: Layout) {
  const events = bar.events.filter(({ grace }) => !grace);
  const alone = (event: Event) =>
    event.fullBar && events.every((other) => other === event || other.staff !== event.staff);
  for (const event of events) event.fullBar = alone(event);
  const timed = events.filter((event) => !event.fullBar);
  settleRests(timed);
  if (!timed.length) {
    bar.length = meter ?? 4;
    for (const event of events) [event.onset, event.length] = [0, bar.length];
    return;
  }
  let { best, shortHand } = fit(timed, meter, space, layout);
  // A whole rest among notes: a hand that is written in the staff of the other one is silent, or
  // it is a half rest after all.
  const long = timed.findIndex((event) => !event.notes.length && event.kind === "whole");
  if (best.cost > WRONG && long >= 0) {
    const [rest] = timed.splice(long, 1);
    const without = fit(timed, meter, space, layout);
    if (without.best.cost < WRONG && !without.shortHand) {
      rest.fullBar = true;
      ({ best, shortHand } = without);
    } else {
      timed.splice(long, 0, rest);
      [rest.kind, rest.length] = ["half", 2];
      ({ best, shortHand } = fit(timed, meter, space, layout));
    }
  }
  timed.forEach((event, i) => (event.onset = best.onsets[i]));
  bar.length = best.length;
  for (const event of events) if (event.fullBar) [event.onset, event.length] = [0, bar.length];
  if (best.cost > WRONG) bar.problem ??= "The notes do not fill the bar";
  else if (shortHand) bar.problem ??= "One hand does not fill the bar";
}

/** Rests that are not printed where they start. */
function settleRests(events: readonly Event[]) {
  for (const event of events) {
    if (event.notes.length) continue;
    const own = events.filter((other) => other.staff === event.staff);
    // The only thing in a staff stands in the middle of the bar.
    if (own.length === 1) event.x = Math.min(...events.map(({ x }) => x));
  }
}

/** Notes that sound together are printed at most this far apart, in spaces: the usual first. */
const COLUMNS = [1.35, 2, 0.8];

function fit(events: readonly Event[], meter: number | null, space: number, layout: Layout) {
  const tries = (late = false) =>
    COLUMNS.map((width) => {
      const found = solve(events, meter, space, width, late);
      return { best: found, shortHand: isShort(events, found.onsets, found.length) };
    }).reduce((a, b) =>
      b.best.cost + Number(b.shortHand) < a.best.cost + Number(a.shortHand) - NEAR ? b : a,
    );
  const plain = tries();
  if (plain.best.cost < WRONG && !plain.shortHand) return plain;
  let best = plain;
  const lengths = events.map(({ length }) => length);
  const groups = tripletsNear(events, layout, space).slice(0, 5);
  const unmarked = threesUnderBeams(events);
  if (unmarked.length) groups.push(unmarked.flat());
  let chosen: number[][] = [];
  for (let pick = 1; pick < 2 ** groups.length; pick++) {
    const picked = groups.filter((_, i) => pick & (2 ** i));
    if (new Set(picked.flat()).size < picked.flat().length) continue;
    for (const i of picked.flat()) events[i].length = (lengths[i] * 2) / 3;
    const found = tries();
    events.forEach((event, i) => (event.length = lengths[i]));
    if (found.best.cost + Number(found.shortHand) < best.best.cost + Number(best.shortHand) - NEAR)
      [best, chosen] = [found, picked];
  }
  for (const run of chosen)
    for (const i of run) {
      events[i].triplet = tripletPlace(run, i, unmarked);
      events[i].length = (lengths[i] * 2) / 3;
    }
  if (best.best.cost < SHORT) return best;
  const late = tries(true);
  return late.best.cost < WRONG && !late.shortHand ? late : best;
}

/**
 * Whether a hand stops short of what was meant. A hand may well have nothing to show for a while,
 * not even a rest, when the melody moves to the other one: then the other starts just there.
 */
function isShort(events: readonly Event[], onsets: readonly number[], length: number): boolean {
  return [...new Set(events.map(({ staff }) => staff))].some((staff) => {
    const own = [...events.keys()].filter((i) => events[i].staff === staff);
    return own.some((i) => {
      const end = onsets[i] + events[i].length;
      if (end > length - NEAR) return false;
      const goesOn = own.some(
        (j) => onsets[j] < end + NEAR && onsets[j] + events[j].length > end + NEAR,
      );
      return !goesOn && !onsets.some((onset) => Math.abs(onset - end) < NEAR);
    });
  });
}

/** With `late`, a hand may also come in where nothing else ends, to be done with the bar. */
function solve(
  events: readonly Event[],
  meter: number | null,
  space: number,
  width: number,
  late: boolean,
) {
  const order = [...events.keys()].sort((a, b) => events[a].x - events[b].x);
  const columns: number[][] = [];
  for (const i of order) {
    const column = columns.at(-1);
    // Notes a second apart, or a rest beside a note, are printed a little apart.
    const together =
      column &&
      events[i].x - events[column[0]].x < width * space &&
      !column.some((j) => events[j].staff === events[i].staff && events[j].stem === events[i].stem);
    const close = column && events[i].x - events[column[0]].x < 0.5 * space;
    if (together || close) column.push(i);
    else columns.push([i]);
  }
  const staves = [...new Set(events.map(({ staff }) => staff))];
  let best = { cost: Infinity, onsets: [] as number[], length: 0 };
  let steps = 0;
  const onsets: number[] = Array.from<number>({ length: events.length }).fill(0);
  const visit = (at: number, start: number) => {
    if (++steps > 3000 || best.cost < NEAR) return;
    for (const i of columns[at]) onsets[i] = start;
    const placed = columns.slice(0, at + 1).flat();
    const ends = placed.map((i) => onsets[i] + events[i].length);
    if (at + 1 < columns.length) {
      // Every column left needs some time of its own.
      if (meter && start + (columns.length - at - 1) * SHORTEST > meter + NEAR) return;
      if (late && meter)
        for (const i of columns[at + 1]) {
          const rest = columns.slice(at + 1).flat();
          const own = rest.filter((j) => events[j].staff === events[i].staff);
          ends.push(meter - own.reduce((sum, j) => sum + events[j].length, 0));
        }
      for (const end of [...new Set(ends.map(tidy))].sort((a, b) => a - b))
        if (end > start + NEAR && (!meter || end < meter + NEAR)) visit(at + 1, end);
      return;
    }
    const length = Math.max(...ends);
    const target = meter && Math.abs(length - meter) < NEAR ? meter : length;
    const short = meter !== null && length < meter - NEAR;
    // A pickup is short on purpose. How short is told by its hands, which end together.
    let cost = short ? 0.5 + (meter - length) * TASTE : length - target;
    if (meter && length > meter + NEAR) cost = 1 + length - meter;
    cost += silence(events, onsets, target);
    // Of two ways to fill the bar, the one in which each hand is busy too.
    for (const staff of staves)
      cost += silence(events, onsets, target, staff) * (short ? 0.5 : TASTE);
    // Rather a short bar than a full one with a hole in it.
    if (cost < SHORT && isShort(events, onsets, target)) cost += SHORT;
    if (cost < best.cost - NEAR) best = { cost, onsets: [...onsets], length: tidy(length) };
  };
  if (columns.length) visit(0, 0);
  if (!best.onsets.length) best = { cost: 99, onsets: events.map(() => 0), length: meter ?? 4 };
  return best;
}

const tidy = (beat: number) => Math.round(beat * 96) / 96;

/**
 * Time without a note or a rest. Print never leaves that open, except that music for beginners
 * shows no rests in a hand while the other one plays: then `staff` tells how much.
 */
function silence(
  events: readonly Event[],
  onsets: readonly number[],
  end: number,
  staff: number | null = null,
) {
  const spans = events
    .flatMap((event, i) =>
      staff === null || event.staff === staff
        ? [{ from: onsets[i], to: onsets[i] + event.length }]
        : [],
    )
    .sort((a, b) => a.from - b.from);
  let reached = 0;
  let open = 0;
  for (const { from, to } of spans) {
    open += Math.max(0, from - reached);
    reached = Math.max(reached, to);
  }
  return open + Math.max(0, end - reached);
}

/** Once a piece has begun with triplets, it often stops marking them. */
const threesUnderBeams = (events: readonly Event[]) =>
  [...new Set(events.map(({ beam }) => beam))]
    .filter((beam) => beam !== null)
    .map((beam) => [...events.keys()].filter((i) => events[i].beam === beam))
    .filter((group) => group.length === 3 && group.every((i) => events[i].length === 0.5));

function tripletPlace(
  run: readonly number[],
  at: number,
  unmarked: readonly number[][],
): Event["triplet"] {
  const group = unmarked.find((three) => three.includes(at)) ?? run;
  if (at === group[0]) return "start";
  return at === group.at(-1) ? "stop" : "middle";
}

/** Runs of notes with a 3 over or under their middle that would last three equal parts. */
function tripletsNear(events: readonly Event[], layout: Layout, space: number): number[][] {
  const threes = [
    ...layout.words.filter(({ text }) => text.trim() === "3"),
    ...layout.marks.filter((mark) => digitOf(mark) === "3"),
  ];
  const groups: { run: number[]; off: number }[] = [];
  for (const staff of new Set(events.map((event) => event.staff)))
    for (const stems of [
      ["up", null],
      ["down", null],
      ["up", "down", null],
    ]) {
      const line = [...events.keys()]
        .filter((i) => events[i].staff === staff && stems.includes(events[i].stem))
        .sort((a, b) => events[a].x - events[b].x);
      for (const three of threes) {
        const x = (three.x0 + three.x1) / 2;
        let best: (typeof groups)[number] | null = null;
        for (let from = 0; from < line.length; from++)
          for (let to = from + 1; to < Math.min(line.length, from + 6); to++) {
            const run = line.slice(from, to + 1);
            const total = run.reduce((sum, i) => sum + events[i].length, 0);
            if (![0.75, 1.5, 3, 6].some((whole) => Math.abs(total - whole) < NEAR)) continue;
            const ys = run.flatMap((i) => events[i].notes.map(({ head }) => head.y));
            if (three.y1 < Math.min(...ys) - 7 * space || three.y0 > Math.max(...ys) + 7 * space)
              continue;
            const off = Math.abs((events[run[0]].x + events[run.at(-1)!].x) / 2 + 0.6 * space - x);
            if (off < 1.3 * space && off < (best?.off ?? Infinity)) best = { run, off };
          }
        if (best && !groups.some(({ run }) => run.join() === best.run.join())) groups.push(best);
      }
    }
  return groups.sort((a, b) => a.off - b.off).map(({ run }) => run);
}

function setVoices(bar: Bar, staves: number) {
  for (let staff = 0; staff < staves; staff++) {
    const events = bar.events
      .filter((event) => event.staff === staff)
      .sort((a, b) => a.onset - b.onset || Number(a.stem === "down") - Number(b.stem === "down"));
    const overlaps = events.some((event, i) =>
      events.slice(i + 1).some((other) => other.onset < event.onset + event.length - NEAR),
    );
    const ends = [0, 0, 0, 0];
    for (const event of events) {
      const wanted = overlaps && event.stem === "down" ? 1 : 0;
      const voice = [wanted, 1 - wanted, 2, 3].find((v) => ends[v] < event.onset + NEAR);
      if (voice === undefined) {
        bar.problem = "Too many voices";
        continue;
      }
      ends[voice] = event.onset + event.length;
      event.voice = staff * 4 + voice + 1;
    }
  }
}

/** Digits from 1 to 5 over or under a note. */
function setFingers(layout: Layout, system: System, bar: Bar, from: number, to: number) {
  const { staves, space } = system;
  const endings = bracketsOf(layout, system).map(({ label }) => label);
  const isEnding = (box: { x0: number; y0: number }) =>
    endings.some((label) => label?.x0 === box.x0 && label.y0 === box.y0);
  const digits = [
    ...layout.words
      .filter(({ text }) => /^[1-5]$/.test(text))
      .map((word) => ({ ...word, digit: Number(word.text) })),
    ...layout.marks
      .filter((mark) => /[1-5]/.test(digitOf(mark) ?? "") && mark.y1 - mark.y0 < 1.45 * space)
      .map((mark) => ({ ...mark, digit: Number(digitOf(mark)) })),
  ].filter(
    ({ x0, x1, y0, y1 }) =>
      systemOf(layout, { y0, y1 }) === system &&
      !isEnding({ x0, y0 }) &&
      x0 > from - space &&
      x1 < to + space &&
      y1 > staves[0].top - 9 * space &&
      y0 < staves.at(-1)!.bottom + 9 * space,
  );
  const found = new Map<Event, typeof digits>();
  for (const digit of digits) {
    const x = (digit.x0 + digit.x1) / 2;
    const y = (digit.y0 + digit.y1) / 2;
    let best: Event | null = null;
    let least = 7 * space;
    for (const event of bar.events) {
      if (!event.notes.length) continue;
      const middle = event.x + 0.6 * space;
      if (Math.abs(x - middle) > 0.95 * space) continue;
      const away = Math.min(...event.notes.map(({ head }) => Math.abs(head.y - y)));
      if (away < least) [best, least] = [event, away];
    }
    if (best) found.set(best, [...(found.get(best) ?? []), digit]);
  }
  for (const [event, list] of found) {
    const notes = [...event.notes].sort((a, b) => a.head.y - b.head.y);
    const sorted = [...list].sort((a, b) => a.y0 - b.y0);
    if (sorted.length === notes.length) notes.forEach((note, i) => (note.finger = sorted[i].digit));
    else if (sorted.length === 1) {
      const above = sorted[0].y0 < notes[0].head.y;
      notes.at(above ? 0 : -1)!.finger = sorted[0].digit;
    }
  }
}

/** Brackets over the bars for the first and the second time, with the number in their corner. */
function readEndings(
  layout: Layout,
  system: System,
  bars: readonly Bar[],
  ends: readonly BarLine[],
  left: number,
) {
  const { staves, space } = system;
  const { top } = staves[0];
  const starts = startsOf(bars, ends, left);
  for (const { line, label } of bracketsOf(layout, system)) {
    if (line.y0 > top) continue;
    const at = starts.findLastIndex((start) => line.x0 > start - 1.5 * space);
    if (at < 0 || at >= bars.length) continue;
    const number = (label?.text.match(/\d/g) ?? []).join(",");
    if (!number) {
      if (bars[at].repeatEnd || bars[at - 1]?.repeatEnd)
        bars[at].problem ??= "An ending without a number";
      continue;
    }
    bars[at].endingStart = number;
    let last = at;
    while (last + 1 < bars.length && line.x1 > starts[last + 1] + 2 * space) last++;
    bars[last].endingStop = number;
  }
}

function bracketsOf(layout: Layout, system: System) {
  const { space } = system;
  const labels = [
    ...layout.words,
    ...layout.marks.flatMap((mark) => {
      const digit = digitOf(mark);
      return digit ? [{ ...mark, text: digit }] : [];
    }),
  ].filter(({ text }) => /^[1-4]\s?\.?(\s?[,-]?\s?[1-4]\s?\.?)*$/.test(text.trim()));
  return layout.across.flatMap((line) => {
    if (line.x1 - line.x0 < 3 * space || systemOf(layout, line) !== system) return [];
    const hook = layout.down.some(
      ({ x0, y0, y1 }) =>
        Math.abs(x0 - line.x0) < 0.3 * space &&
        Math.abs(y0 - line.y0) < 0.4 * space &&
        y1 - y0 > 0.8 * space &&
        y1 - y0 < 4 * space,
    );
    if (!hook) return [];
    const label = labels
      .filter(
        ({ x0, y0 }) =>
          x0 > line.x0 && x0 < line.x0 + 3.2 * space && y0 > line.y0 && y0 < line.y0 + 1.6 * space,
      )
      .sort((a, b) => a.x0 - b.x0)[0];
    return [{ line, label }];
  });
}

/** Ties: a curve from a note to the next one of the same pitch. */
export function setTies(parts: readonly { bars: Bar[]; layout: Layout; system: System }[]) {
  const open: { note: Note; staff: number }[] = [];
  parts.forEach(({ bars, layout, system }, at) => {
    const { space } = system;
    const right = system.staves[0].x1;
    const line = bars.flatMap((bar, i) =>
      bar.events.filter(({ grace }) => !grace).map((event) => ({ event, bar: i })),
    );
    const starts: number[] = [0];
    for (const bar of bars) starts.push(starts.at(-1)! + bar.length);
    const begin = ({ event, bar }: (typeof line)[number]) => starts[bar] + event.onset;
    // What the last system left open ends on the first note here.
    for (const { note, staff } of open.splice(0)) {
      const next = line.find(
        (item) =>
          item.event.staff === staff &&
          begin(item) < NEAR &&
          item.event.notes.some((other) => other.line === note.line),
      );
      const other = next?.event.notes.find(({ line: own }) => own === note.line);
      if (other) join(note, other);
    }
    for (const item of line)
      for (const note of item.event.notes) {
        const { head } = note;
        const curves = layout.curves.filter(
          (curve) =>
            curve.x0 > head.x - 0.6 * space &&
            curve.x0 < head.x1 + 1.3 * space &&
            Math.abs(curve.at(curve.x0) - head.y) < 1.7 * space &&
            curve.y1 - curve.y0 < 2.2 * space,
        );
        if (!curves.length) continue;
        const end = begin(item) + item.event.length;
        const next = line
          .filter(
            (other) =>
              other.event.staff === item.event.staff && Math.abs(begin(other) - end) < NEAR,
          )
          .flatMap((other) => other.event.notes)
          .find((other) => other.line === note.line && !other.accidental);
        const meets = curves.some(
          (curve) =>
            next &&
            curve.x1 > next.head.x0 - 1.3 * space &&
            curve.x1 < next.head.x + 0.6 * space &&
            Math.abs(curve.at(curve.x1) - next.head.y) < 1.7 * space,
        );
        if (next && meets) join(note, next);
        else if (
          at + 1 < parts.length &&
          Math.abs(end - starts.at(-1)!) < NEAR &&
          curves.some((curve) => curve.x1 > right - 2.5 * space)
        )
          open.push({ note, staff: item.event.staff });
      }
  });
}

function join(from: Note, to: Note) {
  from.tieStart = true;
  to.tieStop = true;
  // The sign of the first note holds for the second, in the next bar too.
  to.alter = from.alter;
}

/** Words that say how to play or where to go next. */
export function setWords(
  parts: readonly { bars: Bar[]; layout: Layout; system: System }[],
  isDirection: (word: Words, aboveStaff: boolean) => boolean,
) {
  for (const { bars, layout, system } of parts) {
    const { staves, space } = system;
    for (const word of layout.words) {
      if (systemOf(layout, word) !== system) continue;
      if (!isDirection(word, word.y1 < staves[0].top)) continue;
      if (word.y1 < staves[0].top - 9 * space || word.y0 > staves.at(-1)!.bottom + 6 * space)
        continue;
      const events = bars.flatMap((bar) => bar.events.map((event) => ({ bar, event })));
      const near = events.reduce<(typeof events)[number] | null>(
        (best, item) =>
          !best || Math.abs(item.event.x - word.x0) < Math.abs(best.event.x - word.x0)
            ? item
            : best,
        null,
      );
      near?.bar.words.push({ text: word.text.trim(), onset: near.event.onset });
    }
  }
}

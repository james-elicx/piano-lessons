import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vite-plus/test";
import { stressScore } from "@/components/stage/dev-score";
import {
  frameFor,
  isBlack,
  keyAt,
  keyOutline,
  keysHeightFor,
  LOWEST,
  spanOf,
  type StageSize,
  toFrame,
} from "@/components/stage/geometry";
import { HandPlan } from "@/components/stage/hands";
import { paintKeys } from "@/components/stage/key-paint";
import { buildLane, notesBetween, pixelsPerBeat, soundingAt } from "@/components/stage/lane";
import { spread } from "@/components/stage/overlay";
import { rangeFor } from "@/components/stage/range";
import { odeToJoy } from "@/lib/dev/fixture";
import { groupByOnset } from "@/lib/score/time";
import type { Score } from "@/lib/score/types";
import { prepare } from "@/vendor/openpiano/motion/action";
import keys from "@/vendor/openpiano/motion/data/keys.json";
import { Performer } from "@/vendor/openpiano/motion/performer";
import { views } from "@/vendor/openpiano/motion/views";

const SIZES: StageSize[] = [
  { width: 1440, height: 450, showNotes: true },
  { width: 1280, height: 330, showNotes: true },
  { width: 820, height: 590, showNotes: true },
  { width: 1440, height: 450, showNotes: false },
];
const RANGES: [number, number][] = [
  [43, 72],
  [36, 84],
  [21, 108],
  [90, 108],
];
const everyFrame = () =>
  SIZES.flatMap((size) =>
    RANGES.map((range) => {
      const span = spanOf(range);
      return { size, range, frame: frameFor(size, keysHeightFor(size, span), span) };
    }),
  );

describe("projection", () => {
  it("matches the camera that draws the 3D piano", () => {
    const [eye, look, fov] = views.intimate;
    const camera = new PerspectiveCamera(fov, 16 / 9, 10, 6000);
    camera.position.set(...eye);
    camera.lookAt(new Vector3(...look));
    camera.updateMatrixWorld();
    for (const point of [
      [-500, 0, 0],
      [320, 12.6, -120],
      [40, 0, 60],
    ] as [number, number, number][]) {
      const p = new Vector3(...point).project(camera);
      const [u, v] = toFrame(...point);
      expect(u).toBeCloseTo((p.x + 1) / 2, 6);
      expect(v).toBeCloseTo((1 - p.y) / 2, 6);
    }
  });

  it("shows the whole range, and leaves room for the notes, at every size", () => {
    for (const { size, range, frame } of everyFrame()) {
      const first = frame.columns[range[0] - LOWEST];
      const last = frame.columns[range[1] - LOWEST];
      expect(first.x - first.width / 2).toBeGreaterThanOrEqual(-1);
      expect(last.x + last.width / 2).toBeLessThanOrEqual(size.width + 1);
      expect(frame.crop.x).toBeGreaterThanOrEqual(0);
      expect(frame.crop.x + frame.crop.w).toBeLessThanOrEqual(1.0001);
      if (size.showNotes) expect(frame.hitY).toBeGreaterThan(size.height * 0.35);
      // The front edge of the keys, where the hands play, is always on screen.
      expect(keyOutline(frame, range[0])[2][1]).toBeLessThan(size.height);
    }
  });

  it("puts each falling note over the back of its own key", () => {
    for (const { frame, range } of everyFrame())
      for (let midi = range[0]; midi <= range[1]; midi++) {
        const hit = keyAt(frame, frame.columns[midi - LOWEST].x, frame.keysTop + 1)!;
        // Far from the middle, a raised black key leans over the centre of its white neighbour.
        if (isBlack(midi)) expect(hit).toBe(midi);
        else expect(Math.abs(hit - midi)).toBeLessThanOrEqual(1);
      }
    const { frame } = everyFrame()[0];
    for (const midi of [60, 62, 64, 65, 71])
      expect(keyAt(frame, frame.columns[midi - LOWEST].x, frame.height - 40)).toBe(midi);
    expect(keyAt(frame, 200, frame.keysTop - 5)).toBeNull();
  });
});

describe("rangeFor", () => {
  const { score } = odeToJoy();
  const whites = ([low, high]: [number, number]) =>
    keys.filter((k) => !k.black && k.pitch >= low && k.pitch <= high).length;

  it("covers both hands with a spare key on each side", () => {
    const [low, high] = rangeFor(score, 0, score.length, "both");
    expect(low).toBeLessThan(43);
    expect(high).toBeGreaterThan(67);
    expect(isBlack(low) || isBlack(high)).toBe(false);
  });

  it("never shows less than two and a half octaves", () => {
    for (const hands of ["left", "right"] as const)
      expect(whites(rangeFor(score, 4, 8, hands))).toBeGreaterThanOrEqual(18);
    const top: Score = { ...score, notes: [{ ...score.notes[0], midi: 108 }] };
    expect(rangeFor(top, 0, 4, "both")[1]).toBe(108);
    expect(whites(rangeFor(top, 0, 4, "both"))).toBeGreaterThanOrEqual(18);
  });

  it("stays put between bars that use the same notes, and works for silence", () => {
    expect(rangeFor(score, 0, 8, "right")).toEqual(rangeFor(score, 16, 24, "right"));
    expect(whites(rangeFor(score, 200, 210, "both"))).toBe(18);
  });
});

describe("hands", () => {
  const none = () => false;

  it.each([
    ["a simple piece", odeToJoy().score],
    ["black keys, tenths, leaps and crossed hands", stressScore()],
  ])("rest with the written fingers on the written keys: %s", (_, score) => {
    const plan = new HandPlan(score, "both", 0, score.length);
    const performer = new Performer(prepare(plan.notes).events, true);
    for (const { beat, notes } of groupByOnset(score.notes)) {
      const time = plan.timeAt(beat, false, none);
      performer.at(time);
      for (const { hand, finger, midi } of notes) {
        const pad = performer[hand].pads[finger! - 1];
        const x = hand === "left" ? -pad.x : pad.x;
        const { x: key } = keys[midi - LOWEST];
        expect(Math.abs(x - key), `${hand} ${finger} on ${midi} at ${beat}`).toBeLessThan(7);
        // On the key, not in the air: black keys are 12.6 mm higher.
        expect(pad.y).toBeLessThan(isBlack(midi) ? 26 : 14);
      }
    }
  });

  it("stop just before the keys go down at a moment that waits, and play through one that does not", () => {
    const { score } = odeToJoy();
    const plan = new HandPlan(score, "right", 0, score.length);
    const playing = plan.timeAt(4, true, none);
    const waiting = plan.timeAt(4, true, (midi) => midi === 67);
    expect(waiting).toBeLessThan(playing);
    expect(playing - waiting).toBeLessThan(0.1);
    // Coming up to the moment, the clock runs into the rest position and does not jump.
    const before = plan.timeAt(3.8, true, (midi) => midi === 67);
    expect(before).toBeLessThan(waiting);
    expect(plan.timeAt(3.99, true, (midi) => midi === 67)).toBeCloseTo(waiting, 6);
  });

  it("wait at the first keys of a section, however late it is in the piece", () => {
    const score = stressScore();
    const plan = new HandPlan(score, "right", 16, 22);
    const performer = new Performer(prepare(plan.notes).events, true);
    performer.at(plan.timeAt(12, true, none));
    expect(performer.right.origin.z).toBeLessThan(140);
    // The hand that is not practised stays out of the frame.
    expect(performer.left.origin.z).toBeGreaterThan(300);
  });
});

describe("lane", () => {
  const score = stressScore();
  const lane = buildLane(score, "right", 4, 8);

  it("finds a long note that began before the screen", () => {
    expect(notesBetween(lane, 11.5, 11.6).map((n) => n.name)).toContain("C4");
  });

  it("marks what is practised", () => {
    const at = (beat: number) => soundingAt(lane, beat);
    expect(at(4).filter((n) => n.practised && n.inRange)).toHaveLength(4);
    expect(at(4).filter((n) => !n.practised)).toHaveLength(2);
    expect(at(0.1).some((n) => n.inRange)).toBe(false);
    expect([...lane.names.values()]).toContain("Eb4");
  });

  it("lets a repeated key go dark between the two notes", () => {
    const repeats = buildLane(odeToJoy().score, "right", 0, 32);
    expect(soundingAt(repeats, 0.5)).not.toHaveLength(0);
    expect(soundingAt(repeats, 0.98).filter((n) => n.hand === "right")).toHaveLength(0);
  });

  it("shows four beats, and fewer when sixteenths need the room", () => {
    expect(200 / pixelsPerBeat(lane, 200)).toBeCloseTo(4);
    const fast = buildLane(score, "right", 0, 4);
    expect(0.25 * pixelsPerBeat(fast, 200)).toBeGreaterThan(18);
  });
});

describe("key colours", () => {
  const paint = (
    marks: Parameters<typeof paintKeys>[2],
    pressed: Parameters<typeof paintKeys>[3],
  ) => {
    const into = new Float32Array(88 * 4);
    paintKeys(into, soundingAt(buildLane(odeToJoy().score, "both", 0, 32), 0.5), marks, pressed);
    return (midi: number) => [...into.subarray((midi - LOWEST) * 4, (midi - LOWEST) * 4 + 4)];
  };

  it("lets a wrong key win over everything, and a right one outshine its mark", () => {
    const marks = new Map([[64, { hand: "right", state: "now" }]] as const);
    const asked = paint(marks, new Map())(64);
    const right = paint(marks, new Map([[64, "right-key"]]))(64);
    const wrong = paint(marks, new Map([[64, "wrong-key"]]))(64);
    expect(right[0]).toBeGreaterThan(asked[0]);
    expect(wrong[2]).toBeGreaterThan(wrong[1]);
  });

  it("keeps a held key lit when the same key comes next", () => {
    const held = paint(new Map(), new Map())(48);
    expect(paint(new Map([[48, { hand: "left", state: "next" }]]), new Map())(48)).toEqual(held);
  });
});

describe("finger badges", () => {
  it("move apart only when they touch", () => {
    expect(spread([10, 100], 30)).toEqual([10, 100]);
    const close = spread([100, 110, 300], 30);
    expect(close[1] - close[0]).toBeCloseTo(30);
    expect((close[0] + close[1]) / 2).toBeCloseTo(105);
    expect(close[2]).toBe(300);
  });
});

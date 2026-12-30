import type { Keys3D } from "./keys-3d";
import {
  type Frame,
  frameFor,
  keyAt,
  keysHeightFor,
  LOWEST,
  spanOf,
  type Span,
  type StageSize,
} from "./geometry";
import type { HandPlan } from "./hands";
import { fadePaint, KEY_COUNT, paintKeys } from "./key-paint";
import { buildLane, drawLane, type Lane, soundingAt } from "./lane";
import { drawFlatFingers, drawFlatKeys, drawKeyNames, drawStrip, drawWrongKeys } from "./overlay";
import type { PianoStageProps } from "./types";

const RANGE_GLIDE_MS = 500;
const HANDS_GLIDE_MS = 350;
/** A step of the hands' clock longer than this is a jump, not playing. In seconds. */
const JUMP = 0.4;
/** How fast the hands catch up after waiting on the keys. */
const RELEASE_MS = 45;
const LONGEST_STEP_MS = 50;
const SHARPEST = 2;
/** Frames slower than this for a while mean the graphics chip needs a smaller picture. */
const SLOW_FRAME_MS = 23;
const SLOW_FRAMES = 45;
const MOST_CONTEXT_LOSSES = 2;

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Draws the stage. It owns the only animation loop, which runs while something is changing and
 * stops otherwise. React hands it props; nothing here goes back through React.
 */
export class StageView {
  private readonly overlay: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private props: PianoStageProps;
  private lane: Lane;
  private unsubscribe: () => void;

  private keys: Keys3D | null = null;
  private plan: HandPlan | null = null;
  private makePlan: ((props: PianoStageProps) => HandPlan) | null = null;
  private contextLosses = 0;
  private reportedReady = false;

  private size: StageSize = { width: 0, height: 0, showNotes: true };
  private keysHeight = 0;
  private span: Span;
  private glide: { from: Span; to: Span; start: number } | null = null;
  private frame: Frame | null = null;
  private frameChanged = true;
  private readonly names = document.createElement("canvas");
  private namesChanged = true;

  private readonly paint = new Float32Array(KEY_COUNT * 4);
  private readonly wantedPaint = new Float32Array(KEY_COUNT * 4);
  private readonly travel = new Float32Array(KEY_COUNT);
  private readonly touches = new Map<number, number>();

  private lastTime = 0;
  /** How far the hands are behind the playhead, after resting on a key that waited. */
  private lag = 0;
  private raf = 0;
  private lastTick = 0;
  private slowFrames = 0;
  private sharpness = Math.min(SHARPEST, window.devicePixelRatio || 1);
  private onScreen = true;
  private disposed = false;
  private readonly resizing: ResizeObserver;
  private readonly watching: IntersectionObserver;

  constructor(
    private readonly host: HTMLElement,
    props: PianoStageProps,
  ) {
    this.props = props;
    this.lane = buildLane(props.score, props.hands, props.startBeat, props.endBeat);
    this.span = spanOf(props.range);
    this.overlay = document.createElement("canvas");
    this.overlay.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
    this.ctx = this.overlay.getContext("2d")!;
    host.appendChild(this.overlay);

    this.unsubscribe = props.playhead.subscribe(this.request);
    this.resizing = new ResizeObserver(() => this.measure());
    this.resizing.observe(host);
    this.watching = new IntersectionObserver(([entry]) => {
      this.onScreen = entry.isIntersecting;
      this.request();
    });
    this.watching.observe(host);
    host.addEventListener("pointerdown", this.pointerDown);
    host.addEventListener("pointermove", this.pointerMove);
    for (const end of ["pointerup", "pointercancel", "lostpointercapture"] as const)
      host.addEventListener(end, this.pointerEnd);
    void document.fonts.load("700 20px 'Instrument Sans Variable'").then(() => {
      this.namesChanged = true;
      this.request();
    });
    this.measure();
    void this.load();
  }

  update(props: PianoStageProps) {
    const before = this.props;
    this.props = props;
    const partChanged =
      props.score !== before.score ||
      props.hands !== before.hands ||
      props.startBeat !== before.startBeat ||
      props.endBeat !== before.endBeat;
    if (partChanged) {
      this.lane = buildLane(props.score, props.hands, props.startBeat, props.endBeat);
      this.namesChanged = true;
      this.replan(HANDS_GLIDE_MS);
    }
    if (props.playhead !== before.playhead) {
      this.unsubscribe();
      this.unsubscribe = props.playhead.subscribe(this.request);
    }
    if (props.showHands !== before.showHands) this.keys?.showHands(props.showHands);
    if (props.showLabels !== before.showLabels) this.namesChanged = true;
    if (props.showNotes !== before.showNotes) this.measure();
    if (props.range[0] !== before.range[0] || props.range[1] !== before.range[1]) this.reframe();
    this.request();
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.unsubscribe();
    this.resizing.disconnect();
    this.watching.disconnect();
    this.host.removeEventListener("pointerdown", this.pointerDown);
    this.host.removeEventListener("pointermove", this.pointerMove);
    for (const end of ["pointerup", "pointercancel", "lostpointercapture"] as const)
      this.host.removeEventListener(end, this.pointerEnd);
    for (const pointer of this.touches.keys()) this.hold(pointer, null);
    this.dropKeys();
    this.overlay.remove();
  }

  // ---- 3D keys, with the flat keyboard until they load and whenever they fail

  private async load() {
    try {
      const { Keys3D, HandPlan } = await import("./keys-3d");
      const keys = await Keys3D.create();
      if (this.disposed) return keys.dispose();
      this.makePlan = (p) => new HandPlan(p.score, p.hands, p.startBeat, p.endBeat);
      this.keys = keys;
      keys.canvas.addEventListener("webglcontextlost", this.contextLost);
      keys.canvas.style.cssText = "position:absolute;left:0;bottom:0;width:100%";
      this.host.insertBefore(keys.canvas, this.overlay);
      keys.showHands(this.props.showHands);
      this.replan(0);
      this.sizeCanvases();
    } catch (error) {
      if (this.disposed) return;
      this.dropKeys();
      console.warn("The 3D piano could not start, so the flat keyboard is shown.", error);
      this.reportReady();
    }
    this.request();
  }

  private contextLost = (event: Event) => {
    event.preventDefault();
    this.dropKeys();
    this.request();
    if (++this.contextLosses <= MOST_CONTEXT_LOSSES)
      setTimeout(() => !this.disposed && void this.load(), 1000);
  };

  private dropKeys() {
    this.keys?.canvas.removeEventListener("webglcontextlost", this.contextLost);
    this.keys?.dispose();
    this.keys = null;
  }

  private reportReady() {
    if (this.reportedReady) return;
    this.reportedReady = true;
    this.props.onReady?.();
  }

  private replan(glideMs: number) {
    if (!this.makePlan || !this.keys) return;
    this.plan = this.makePlan(this.props);
    this.keys.setPlan(this.plan, reducedMotion() ? 0 : glideMs);
    this.lastTime = this.handTime();
    this.lag = this.plan.timeAt(this.props.playhead.beat, true, () => false) - this.lastTime;
  }

  // ---- Size and range

  private measure() {
    this.size = {
      width: this.host.clientWidth,
      height: this.host.clientHeight,
      showNotes: this.props.showNotes,
    };
    this.glide = null;
    this.span = spanOf(this.props.range);
    this.sizeCanvases();
  }

  private reframe() {
    const to = spanOf(this.props.range);
    if (reducedMotion() || !this.frame) {
      this.span = to;
      this.glide = null;
    } else this.glide = { from: this.span, to, start: performance.now() };
    this.sizeCanvases();
  }

  private sizeCanvases() {
    const { width, height } = this.size;
    if (!width || !height) return;
    this.keysHeight = keysHeightFor(this.size, spanOf(this.props.range));
    const ratio = Math.min(SHARPEST, window.devicePixelRatio || 1);
    const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
    if (this.overlay.width !== w || this.overlay.height !== h) {
      this.overlay.width = w;
      this.overlay.height = h;
    }
    if (this.keys) {
      this.keys.canvas.style.height = `${this.keysHeight}px`;
      this.keys.resize(width * this.sharpness, this.keysHeight * this.sharpness);
    }
    this.frameChanged = true;
    // Resizing clears a canvas, so draw again before the browser paints an empty one.
    cancelAnimationFrame(this.raf);
    this.tick(performance.now());
  }

  // ---- The loop

  private request = () => {
    if (!this.raf && this.onScreen && !this.disposed) this.raf = requestAnimationFrame(this.tick);
  };

  private tick = (now: number) => {
    this.raf = 0;
    if (!this.size.width || !this.size.height) return;
    const sinceLast = this.lastTick ? now - this.lastTick : 16;
    const elapsed = Math.max(0, Math.min(LONGEST_STEP_MS, sinceLast));
    let busy = this.moveFrame(now);
    busy = this.moveKeys(elapsed) || busy;
    busy = this.drawKeys(elapsed) || busy;
    this.drawOverlay();
    this.watchSpeed(sinceLast);
    // A gap after a rest must not count as one long frame.
    this.lastTick = busy || this.props.playhead.moving ? now : 0;
    if (busy) this.request();
  };

  private moveFrame(now: number): boolean {
    if (this.glide) {
      const { from, to, start } = this.glide;
      const k = Math.min(1, Math.max(0, now - start) / RANGE_GLIDE_MS);
      const eased = k * k * (3 - 2 * k);
      this.span = {
        left: from.left + (to.left - from.left) * eased,
        right: from.right + (to.right - from.right) * eased,
      };
      if (k === 1) this.glide = null;
      this.frameChanged = true;
    }
    if (this.frameChanged) {
      this.frame = frameFor(this.size, this.keysHeight, this.span);
      this.keys?.setCrop(this.frame.crop);
      this.frameChanged = false;
      this.namesChanged = true;
    }
    return this.glide !== null;
  }

  /** Colours fade and pressed keys sink over a few frames. */
  private moveKeys(elapsed: number): boolean {
    const { marks, pressed, playhead, lit } = this.props;
    paintKeys(this.wantedPaint, soundingAt(this.lane, playhead.beat), marks, pressed, lit);
    let busy = fadePaint(this.paint, this.wantedPaint, elapsed);
    const touched = new Set(this.touches.values());
    for (let i = 0; i < KEY_COUNT; i++) {
      const wanted = pressed.has(i + LOWEST) || touched.has(i + LOWEST) ? 1 : 0;
      const gap = wanted - this.travel[i];
      if (gap === 0) continue;
      const step = elapsed / (gap > 0 ? 35 : 90);
      this.travel[i] = Math.abs(gap) <= step ? wanted : this.travel[i] + Math.sign(gap) * step;
      busy = true;
    }
    return busy;
  }

  private handTime(): number {
    const { playhead, marks } = this.props;
    if (!this.plan) return 0;
    return this.plan.timeAt(playhead.beat, playhead.moving, (midi) => {
      const state = marks.get(midi)?.state;
      return state === "now" || state === "done";
    });
  }

  private drawKeys(elapsed: number): boolean {
    if (!this.keys || !this.plan) return false;
    const { playhead } = this.props;
    const wanted = this.handTime();
    const live = this.plan.timeAt(playhead.beat, true, () => false);
    // Rest on the keys while they wait, then press and catch up without a jerk.
    const lag = live - wanted;
    this.lag =
      lag > this.lag && playhead.moving
        ? lag
        : lag + (this.lag - lag) * Math.exp(-elapsed / RELEASE_MS);
    if (Math.abs(this.lag - lag) < 0.001) this.lag = lag;
    const time = live - this.lag;
    const step = time - this.lastTime;
    if ((step < -0.06 || step > JUMP) && !reducedMotion()) this.keys.glide(HANDS_GLIDE_MS);
    this.lastTime = time;

    if (this.namesChanged) this.printNames(this.keys);
    this.keys.setPaint(this.paint);
    this.keys.setTravel(this.travel);
    this.keys.draw(time);
    this.reportReady();
    return this.keys.gliding || this.lag !== lag;
  }

  private printNames(keys: Keys3D) {
    const { frame, names } = this;
    const { showLabels } = this.props;
    if (!frame) return;
    names.width = keys.canvas.width;
    names.height = keys.canvas.height;
    const ctx = names.getContext("2d")!;
    ctx.scale(names.width / frame.width, names.height / frame.keysHeight);
    ctx.translate(0, -frame.keysTop);
    if (showLabels !== "none") drawKeyNames(ctx, frame, showLabels, this.lane.names);
    keys.setNames(names);
    this.namesChanged = false;
  }

  private drawOverlay() {
    const { ctx, frame, overlay } = this;
    if (!frame) return;
    const { showNotes, showLabels, showHands, marks, pressed, playhead } = this.props;
    const ratio = overlay.width / frame.width;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, frame.width, frame.height);
    if (!this.keys) {
      drawFlatKeys(ctx, frame, this.paint, this.travel);
      if (showLabels !== "none") drawKeyNames(ctx, frame, showLabels, this.lane.names);
      if (showHands) drawFlatFingers(ctx, frame, marks);
    }
    if (showNotes) drawLane(ctx, frame, this.lane, playhead.beat);
    drawWrongKeys(ctx, frame, pressed);
    drawStrip(ctx, frame, marks, pressed);
  }

  /** Trades sharpness for smoothness on slow graphics. It never goes back up, to avoid flicker. */
  private watchSpeed(frameMs: number) {
    if (!this.keys || this.sharpness <= 1 || !this.lastTick) return;
    this.slowFrames =
      frameMs > SLOW_FRAME_MS ? this.slowFrames + 1 : Math.max(0, this.slowFrames - 2);
    if (this.slowFrames < SLOW_FRAMES) return;
    this.slowFrames = 0;
    this.sharpness = Math.max(1, this.sharpness - 0.5);
    this.sizeCanvases();
  }

  // ---- Touch and mouse: any number of fingers, sliding from key to key

  private keyUnder(event: PointerEvent): number | null {
    if (!this.frame) return null;
    const box = this.host.getBoundingClientRect();
    return keyAt(this.frame, event.clientX - box.left, event.clientY - box.top);
  }

  private pointerDown = (event: PointerEvent) => {
    const midi = this.keyUnder(event);
    if (midi === null || event.button !== 0) return;
    event.preventDefault();
    this.host.setPointerCapture(event.pointerId);
    this.hold(event.pointerId, midi);
  };

  private pointerMove = (event: PointerEvent) => {
    if (this.touches.has(event.pointerId)) this.hold(event.pointerId, this.keyUnder(event));
  };

  private pointerEnd = (event: Event) => {
    const { pointerId } = event as PointerEvent;
    this.hold(pointerId, null);
    this.touches.delete(pointerId);
  };

  private hold(pointer: number, midi: number | null) {
    const before = this.touches.get(pointer);
    if (before === (midi ?? NO_KEY)) return;
    // The entry stays while the pointer is down, so sliding back onto the keys plays again.
    this.touches.set(pointer, midi ?? NO_KEY);
    const others = [...this.touches].filter(([id]) => id !== pointer).map(([, key]) => key);
    if (before !== undefined && before !== NO_KEY && !others.includes(before))
      this.props.onKeyUp?.(before);
    if (midi !== null && !others.includes(midi)) this.props.onKeyDown?.(midi);
    this.request();
  }
}

const NO_KEY = -1;

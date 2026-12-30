import keys from "@/vendor/openpiano/motion/data/keys.json";
import { views } from "@/vendor/openpiano/motion/views";

/**
 * Where everything is on screen. The 3D piano is drawn by a fixed overhead camera through a movable
 * crop. The same pinhole projection is worked out here, without three.js, so falling notes, labels,
 * touch and the 2D fallback all agree with the 3D keys to the pixel.
 *
 * World units are millimetres: x along the keyboard, y up, z towards the player. White key tops are
 * at y = 0, their front edge at z = 0.
 */
export const LOWEST = 21;
export const HIGHEST = 108;
const KEY_BACK = -150;
const BLACK_TOP = 12.6;
const BLACK_FRONT = -55.6;
const FRAME_ASPECT = 16 / 9;

/** Room below the keys for the back of the hand. */
const BELOW_KEYS = 24;
const BELOW_KEYS_MAX = 78;
/** With less key than this on show, the black keys no longer read as black keys. */
const SHORTEST_KEY = 92;
/** Depth may be foreshortened this much, as if the camera were tilted, before keys are cut. */
const FORESHORTEN = 0.8;
const KEYS_SHARE = 0.53;

const [eye, look, fov] = views.intimate;
const forward = normalize([look[0] - eye[0], look[1] - eye[1], look[2] - eye[2]]);
const up = [0, -forward[2], forward[1]];
const zoomY = 1 / Math.tan((fov * Math.PI) / 360);
const zoomX = zoomY / FRAME_ASPECT;

function normalize(v: number[]) {
  const length = Math.hypot(...v);
  return v.map((n) => n / length);
}

/** Position in the full camera frame, 0 to 1 from the top left. */
export function toFrame(x: number, y: number, z: number): [u: number, v: number] {
  const dy = y - eye[1];
  const dz = z - eye[2];
  const depth = dy * forward[1] + dz * forward[2];
  return [
    0.5 + ((x - eye[0]) * zoomX) / depth / 2,
    0.5 - ((dy * up[1] + dz * up[2]) * zoomY) / depth / 2,
  ];
}

/** The point on the horizontal plane at height `y` seen at a frame position. */
function fromFrame(u: number, v: number, y: number): { x: number; z: number } {
  const a = (u * 2 - 1) / zoomX;
  const b = (1 - v * 2) / zoomY;
  const dirY = forward[1] + b * up[1];
  const t = (y - eye[1]) / dirY;
  return { x: eye[0] + a * t, z: eye[2] + (forward[2] + b * up[2]) * t };
}

export interface Crop {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The keyboard span on show, in millimetres. Fractional so it can glide. */
export interface Span {
  left: number;
  right: number;
}

export interface StageSize {
  width: number;
  height: number;
  showNotes: boolean;
}

export interface KeyColumn {
  midi: number;
  black: boolean;
  /** Centre and width at the back edge of the keys, in pixels. */
  x: number;
  width: number;
}

export interface Frame {
  width: number;
  height: number;
  /** Notes reach their moment here. */
  hitY: number;
  /** Top of the visible keys. The strip with finger badges lies between `hitY` and this. */
  keysTop: number;
  keysHeight: number;
  crop: Crop;
  /** Width of a white key at the back edge. */
  keyWidth: number;
  columns: KeyColumn[];
}

const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
export const isBlack = (midi: number) => keys[midi - LOWEST].black;

export function spanOf([low, high]: readonly [number, number]): Span {
  const a = clamp(Math.min(low, high), LOWEST, HIGHEST);
  const b = clamp(Math.max(low, high), LOWEST, HIGHEST);
  return { left: keys[a - LOWEST].limits[0] - 3, right: keys[b - LOWEST].limits[1] + 3 };
}

const stripHeight = (height: number) => (height < 360 ? 32 : 40);
const frameV = (z: number) => toFrame(0, 0, z)[1];
/** Pixels per unit of frame height when nothing is foreshortened. */
const pixelsPerFrame = (width: number, w: number) => width / w / FRAME_ASPECT;

/** Share of the camera frame the width of the stage shows. */
function cropWidth(size: StageSize, keysHeight: number, span: Span) {
  const wanted = toFrame(span.right, 0, 0)[0] - toFrame(span.left, 0, 0)[0];
  // Zoom out until enough of each key fits in the height.
  const deepest = (frameV(BELOW_KEYS) - frameV(-SHORTEST_KEY)) * FORESHORTEN;
  return Math.min(1, Math.max(wanted, (deepest * size.width) / FRAME_ASPECT / keysHeight));
}

/** Height given to the keyboard. It depends on the final range only, so it never moves in a glide. */
export function keysHeightFor(size: StageSize, span: Span): number {
  const most = size.showNotes
    ? size.height * KEYS_SHARE
    : Math.max(1, size.height - stripHeight(size.height));
  const w = cropWidth(size, most, span);
  const useful = (frameV(BELOW_KEYS_MAX) - frameV(KEY_BACK)) * pixelsPerFrame(size.width, w);
  return Math.max(1, Math.round(Math.min(most, useful)));
}

export function frameFor(size: StageSize, keysHeight: number, span: Span): Frame {
  const { width, height } = size;
  const w = cropWidth(size, keysHeight, span);
  const scale = pixelsPerFrame(width, w);
  const bottom = frameV(BELOW_KEYS);
  const back = frameV(KEY_BACK);
  const squash = clamp(keysHeight / ((bottom - back) * scale), FORESHORTEN, 1);
  const h = keysHeight / (scale * squash);
  const y = Math.max(back, bottom - h);
  const centre = (toFrame(span.left, 0, 0)[0] + toFrame(span.right, 0, 0)[0]) / 2;
  const crop = { x: clamp(centre - w / 2, 0, 1 - w), y, w, h };

  const keysTop = height - keysHeight;
  const toX = (u: number) => ((u - crop.x) / crop.w) * width;
  const depthAt = [0, BLACK_TOP].map((plane) => fromFrame(0.5, y, plane).z);
  const columns = keys.map(({ pitch, black, limits }) => {
    const z = depthAt[black ? 1 : 0];
    const plane = black ? BLACK_TOP : 0;
    const left = toX(toFrame(limits[0], plane, z)[0]);
    const right = toX(toFrame(limits[1], plane, z)[0]);
    return { midi: pitch, black, x: (left + right) / 2, width: right - left };
  });
  return {
    width,
    height,
    hitY: keysTop - stripHeight(height),
    keysTop,
    keysHeight,
    crop,
    keyWidth: columns[60 - LOWEST].width,
    columns,
  };
}

/** Stage pixels of a point on the piano. */
export function toStage(frame: Frame, x: number, y: number, z: number): [x: number, y: number] {
  const [u, v] = toFrame(x, y, z);
  const { crop } = frame;
  return [
    ((u - crop.x) / crop.w) * frame.width,
    frame.keysTop + ((v - crop.y) / crop.h) * frame.keysHeight,
  ];
}

/** The key at a stage pixel, or null. */
export function keyAt(frame: Frame, px: number, py: number): number | null {
  if (py < frame.keysTop) return null;
  const u = frame.crop.x + (px / frame.width) * frame.crop.w;
  const v = frame.crop.y + ((py - frame.keysTop) / frame.keysHeight) * frame.crop.h;
  const find = (black: boolean) => {
    const { x, z } = fromFrame(u, v, black ? BLACK_TOP : 0);
    if (z < KEY_BACK || z > (black ? BLACK_FRONT : 16)) return undefined;
    return keys.find((k) => k.black === black && x >= k.limits[0] && x <= k.limits[1]);
  };
  return (find(true) ?? find(false))?.pitch ?? null;
}

/** Corners of a key's top face in stage pixels: back left, back right, front right, front left. */
export function keyOutline(frame: Frame, midi: number): [number, number][] {
  const { black, limits } = keys[midi - LOWEST];
  const y = black ? BLACK_TOP : 0;
  const front = black ? BLACK_FRONT : 0;
  return [
    toStage(frame, limits[0], y, KEY_BACK),
    toStage(frame, limits[1], y, KEY_BACK),
    toStage(frame, limits[1], y, front),
    toStage(frame, limits[0], y, front),
  ];
}

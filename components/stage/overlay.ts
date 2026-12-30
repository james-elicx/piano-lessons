import type { Hand } from "@/lib/score/types";
import { HAND_COLOUR, INK, prettyName, whiteKeyName } from "./colours";
import { type Frame, HIGHEST, isBlack, keyOutline, LOWEST } from "./geometry";
import type { KeyMark, PressedKey } from "./types";

type Ctx = CanvasRenderingContext2D;

/** Pushes neighbours apart to at least `gap`, moving each group as little as possible. */
export function spread(positions: readonly number[], gap: number): number[] {
  const groups: { sum: number; count: number }[] = [];
  positions.forEach((x, i) => {
    groups.push({ sum: x - i * gap, count: 1 });
    while (groups.length > 1) {
      const [before, last] = groups.slice(-2);
      if (before.sum / before.count <= last.sum / last.count) break;
      groups.splice(-2, 2, { sum: before.sum + last.sum, count: before.count + last.count });
    }
  });
  return groups
    .flatMap(({ sum, count }) => Array<number>(count).fill(sum / count))
    .map((start, i) => start + i * gap);
}

interface Badge {
  midi: number;
  kind: "now" | "done" | "next" | "wrong";
  hand?: Hand;
  text: string;
}

function badgesFor(
  marks: ReadonlyMap<number, KeyMark>,
  pressed: ReadonlyMap<number, PressedKey>,
): Badge[] {
  const badges: Badge[] = [];
  for (const [midi, { hand, state, finger }] of marks)
    if (pressed.get(midi) !== "wrong-key")
      badges.push({ midi, kind: state, hand, text: finger ? String(finger) : "" });
  for (const [midi, kind] of pressed)
    if (kind === "wrong-key") badges.push({ midi, kind: "wrong", text: "" });
  return badges.sort((a, b) => a.midi - b.midi);
}

/** The strip between the lane and the keys: which finger, right above the key it belongs to. */
export function drawStrip(
  ctx: Ctx,
  frame: Frame,
  marks: ReadonlyMap<number, KeyMark>,
  pressed: ReadonlyMap<number, PressedKey>,
) {
  const { width, hitY, keysTop } = frame;
  ctx.fillStyle = "#08090b";
  ctx.fillRect(0, hitY, width, keysTop - hitY);
  ctx.fillStyle = "rgba(243,244,246,0.8)";
  ctx.fillRect(0, hitY - 1, width, 2);

  const badges = badgesFor(marks, pressed);
  const radius = (keysTop - hitY) / 2 - 4;
  const y = (hitY + keysTop) / 2 - 0.5;
  const targets = badges.map(({ midi }) => frame.columns[midi - LOWEST].x);
  const places = spread(targets, radius * 2 + 3);
  badges.forEach((badge, i) => drawBadge(ctx, badge, places[i], y, radius, targets[i], keysTop));
}

function drawBadge(
  ctx: Ctx,
  badge: Badge,
  x: number,
  y: number,
  radius: number,
  target: number,
  keysTop: number,
) {
  const colour = badge.hand ? HAND_COLOUR[badge.hand] : INK.wrong;
  ctx.globalAlpha = badge.kind === "next" ? 0.75 : 1;
  ctx.strokeStyle = colour;
  ctx.lineWidth = badge.kind === "next" ? 2 : 4;
  ctx.beginPath();
  ctx.moveTo(x, y + radius - 1);
  ctx.lineTo(target, keysTop);
  ctx.stroke();

  const filled = badge.kind === "now" || badge.kind === "wrong";
  ctx.beginPath();
  ctx.arc(x, y, filled ? radius : radius - 1, 0, Math.PI * 2);
  ctx.fillStyle = filled ? colour : "#08090b";
  ctx.fill();
  if (!filled) {
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  if (badge.kind === "wrong") cross(ctx, x, y, radius * 0.42, "#1d0509", 3.5);
  else if (badge.kind === "done") tick(ctx, x, y, radius * 0.5, colour);
  else {
    ctx.fillStyle = filled ? INK.dark : colour;
    ctx.font = `700 ${Math.round(radius * (filled ? 1.45 : 1.2))}px ${INK.font}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(badge.text, x, y + radius * (filled ? 0.52 : 0.43));
  }
  ctx.globalAlpha = 1;
}

function cross(ctx: Ctx, x: number, y: number, r: number, colour: string, width: number) {
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x - r, y - r);
  ctx.lineTo(x + r, y + r);
  ctx.moveTo(x + r, y - r);
  ctx.lineTo(x - r, y + r);
  ctx.stroke();
  ctx.lineCap = "butt";
}

function tick(ctx: Ctx, x: number, y: number, r: number, colour: string) {
  ctx.strokeStyle = colour;
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(x - r, y + r * 0.05);
  ctx.lineTo(x - r * 0.25, y + r * 0.7);
  ctx.lineTo(x + r, y - r * 0.65);
  ctx.stroke();
  ctx.lineCap = "butt";
}

/** Note names at the back of the keys, where hands seldom are. */
export function drawKeyNames(
  ctx: Ctx,
  frame: Frame,
  show: "practice" | "all",
  names: ReadonlyMap<number, string>,
) {
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  for (const { midi, black, x, width } of frame.columns) {
    if (x < -width || x > frame.width + width) continue;
    const written = names.get(midi);
    const used = written !== undefined;
    if (!used && (show === "practice" || black)) continue;
    const size = Math.max(14, Math.min(19, Math.round(width * (black ? 0.52 : 0.36))));
    ctx.font = `${used ? 700 : 500} ${size}px ${INK.font}`;
    ctx.fillStyle = black ? "#ffffff" : used ? "#17130e" : "rgba(23,19,14,0.6)";
    const [left, right] = visiblePart(frame, midi);
    const octave = midi % 12 === 0 ? String(Math.floor(midi / 12) - 1) : "";
    const label = written ? prettyName(written) : whiteKeyName(midi);
    const fits = ctx.measureText(label + octave).width <= right - left;
    // On narrow keys the names of neighbours would run together, so the white ones move down.
    const row = !black && width < 42 ? size + 5 : 0;
    ctx.fillText(fits ? label + octave : label, (left + right) / 2, frame.keysTop + size + 7 + row);
  }
}

/** The back of a white key shows only between its black neighbours, not around its centre. */
function visiblePart(frame: Frame, midi: number): [left: number, right: number] {
  const edges = (key: number) => {
    const { x, width } = frame.columns[key - LOWEST];
    return [x - width / 2, x + width / 2] as const;
  };
  const [left, right] = edges(midi);
  if (isBlack(midi)) return [left, right];
  const blackAt = (key: number) => key >= LOWEST && key <= HIGHEST && isBlack(key);
  return [
    blackAt(midi - 1) ? edges(midi - 1)[1] : left,
    blackAt(midi + 1) ? edges(midi + 1)[0] : right,
  ];
}

/** The colour of a wrong key is not enough for everyone, so its front edge also carries a cross. */
export function drawWrongKeys(ctx: Ctx, frame: Frame, pressed: ReadonlyMap<number, PressedKey>) {
  for (const [midi, kind] of pressed) {
    if (kind !== "wrong-key" || midi < LOWEST || midi - LOWEST >= frame.columns.length) continue;
    const [, , [right, front], [left]] = keyOutline(frame, midi);
    const r = (right - left) * 0.2;
    cross(ctx, (left + right) / 2, front - r * 2.4, r, "#ffffff", Math.max(3, r * 0.42));
  }
}

/** The 2D keyboard, for browsers without WebGL2 and while the 3D piano loads. */
export function drawFlatKeys(ctx: Ctx, frame: Frame, paint: Float32Array, travel: Float32Array) {
  ctx.fillStyle = "#0b0a0a";
  ctx.fillRect(0, frame.keysTop, frame.width, frame.keysHeight);
  for (const black of [false, true])
    for (const column of frame.columns) {
      if (column.black !== black) continue;
      if (column.x < -column.width || column.x > frame.width + column.width) continue;
      const corners = keyOutline(frame, column.midi);
      const i = column.midi - LOWEST;
      const down = travel[i];
      ctx.beginPath();
      corners.forEach(([px, py], n) =>
        ctx[n ? "lineTo" : "moveTo"](
          px + [0.75, -0.75, -0.75, 0.75][n],
          py + (n > 1 ? down * 3 : 0),
        ),
      );
      ctx.closePath();
      ctx.fillStyle = black ? (down ? "#2c2c30" : "#1c1c20") : down ? "#cfc9bf" : "#e9e5dc";
      ctx.fill();
      const [r, g, b, amount] = paint.subarray(i * 4, i * 4 + 4);
      if (amount > 0) {
        const to255 = (v: number) => Math.round(Math.min(1, v) * 255);
        ctx.fillStyle = `rgba(${to255(r)},${to255(g)},${to255(b)},${amount * 0.9})`;
        ctx.fill();
      }
      if (black) {
        const [, , [right, front], [left]] = corners;
        ctx.fillStyle = "rgba(255,255,255,0.1)";
        ctx.fillRect(left + 2, front - 7 + down * 3, right - left - 4, 5);
      }
    }
}

/** Stands in for the hands on the flat keyboard: the finger number on the key it plays. */
export function drawFlatFingers(ctx: Ctx, frame: Frame, marks: ReadonlyMap<number, KeyMark>) {
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  for (const [midi, { hand, state, finger }] of marks) {
    if (!finger || state === "next" || !frame.columns[midi - LOWEST]) continue;
    const [, [, back], [right, front], [left]] = keyOutline(frame, midi);
    const x = (left + right) / 2;
    const radius = Math.min(20, (right - left) * 0.42);
    const y = Math.max(back + radius, front - radius - 8);
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = "#14161a";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = HAND_COLOUR[hand];
    ctx.stroke();
    ctx.fillStyle = HAND_COLOUR[hand];
    ctx.font = `700 ${Math.round(radius * 1.3)}px ${INK.font}`;
    ctx.fillText(String(finger), x, y + radius * 0.46);
  }
}

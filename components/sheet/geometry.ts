import type { EngravedMeasure, EngravedSystem, Head } from "./engraving";

/**
 * Reads positions straight from Verovio's SVG text. Asking the browser instead (getBBox) would
 * force a layout per note and would need every system in the page; this also runs in a worker.
 */

/** One staff space in Verovio's drawing units at its default `unit` of 9. */
const SPACE = 180;
const GLYPH_SCALE = 0.72;

/** SMuFL notehead widths in staff spaces. Anything else is close to a quarter notehead. */
const HEAD_WIDTH: Record<string, number> = { E0A0: 2.4, E0A2: 1.69, E0A3: 1.18, E0A4: 1.18 };
/** How far clefs reach above and below their origin, in staff spaces. */
const CLEF_REACH: Record<string, [number, number]> = { E050: [4.5, 2.8], E062: [1.2, 2.6] };

const SIGNATURES = new Set(["clef", "keySig", "meterSig"]);

const TAG = /<(\/?)(g|use|path|text|tspan|polygon|rect|ellipse)\b([^>]*?)(\/?)>/g;
const attribute = (attributes: string, name: string) =>
  new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attributes)?.[1];

interface Group {
  kind: string;
  id: string;
}

export function readSystem(raw: string, targetWidth: number): EngravedSystem {
  const [, , viewWidth] = (attribute(raw.slice(0, raw.indexOf(">")), "viewBox") ?? "0 0 1 1")
    .split(" ")
    .map(Number);
  // The outer viewBox is a tenth of the drawing units.
  const scale = targetWidth / (viewWidth * 10);

  const measures: EngravedMeasure[] = [];
  const heads: Record<string, Head> = {};
  const rests: Record<string, number> = {};
  const staffOf: Record<string, string> = {};
  let staff = "";
  const stack: Group[] = [];
  let staffTop = Infinity;
  let staffBottom = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  const reach = (from: number, to = from) => {
    top = Math.min(top, from);
    bottom = Math.max(bottom, to);
  };
  const inside = (kind: string) => stack.findLast((group) => group.kind === kind);

  const body = raw.slice(raw.indexOf('class="definition-scale"'));
  let textY = 0;
  for (const [, closing, tag, attributes, selfClosing] of body.matchAll(TAG)) {
    if (tag === "g") {
      if (closing) {
        stack.pop();
        continue;
      }
      const kind = attribute(attributes, "class")?.split(" ")[0] ?? "";
      const id = attribute(attributes, "id") ?? "";
      if (!selfClosing) stack.push({ kind, id });
      if (kind === "staff") staff = attribute(attributes, "data-n") ?? "";
      if (kind === "measure") measures.push({ id, left: Infinity, start: 0, right: -Infinity });
      continue;
    }
    if (closing || inside("placeholder") || inside("section")) continue;

    const parent = stack.at(-1);
    if (tag === "path") {
      const data = attribute(attributes, "d") ?? "";
      const numbers = data.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
      for (let i = 1; i < numbers.length; i += 2) reach(numbers[i]);
      if (parent?.kind === "staff" && numbers.length === 4 && numbers[1] === numbers[3]) {
        const measure = measures.at(-1);
        if (measure) {
          measure.left = Math.min(measure.left, numbers[0]);
          measure.right = Math.max(measure.right, numbers[2]);
        }
        staffTop = Math.min(staffTop, numbers[1]);
        staffBottom = Math.max(staffBottom, numbers[1]);
      }
    } else if (tag === "text" || tag === "tspan") {
      const y = attribute(attributes, "y");
      if (y) textY = Number(y);
      const size = Number.parseFloat(attribute(attributes, "font-size") ?? "0");
      if (size) reach(textY - size * 0.75, textY + size * 0.1);
    } else if (tag === "use") {
      const place = /translate\((-?[\d.]+),\s*(-?[\d.]+)\)(?:\s*scale\((-?[\d.]+))?/.exec(
        attributes,
      );
      if (!place) continue;
      const [x, y] = [Number(place[1]), Number(place[2])];
      const size = Number(place[3] ?? GLYPH_SCALE) / GLYPH_SCALE;
      const glyph = /#([0-9A-F]{4})/.exec(attributes)?.[1] ?? "";
      const [up, down] = CLEF_REACH[glyph] ?? [0.8, 0.8];
      reach(y - up * size * SPACE, y + down * size * SPACE);

      const signature = parent && SIGNATURES.has(parent.kind) && stack.at(-2)?.kind === "staff";
      const measure = measures.at(-1);
      if (signature && measure) measure.start = Math.max(measure.start, x + SPACE * 2.6);

      if (parent?.kind === "notehead") {
        const note = inside("note");
        if (!note) continue;
        const halfWidth = ((HEAD_WIDTH[glyph] ?? 1.18) * size * SPACE) / 2;
        staffOf[note.id] = staff;
        const known = heads[note.id];
        heads[note.id] = {
          x: x + halfWidth,
          y,
          halfWidth,
          solid: glyph === "E0A4",
          left: Math.min(x, known?.left ?? Infinity),
          right: Math.max(x + halfWidth * 2, known?.right ?? -Infinity),
        };
      } else if (parent?.kind === "accid") {
        const note = inside("note");
        const head = note && heads[note.id];
        if (head) head.left = Math.min(head.left, x);
      } else if (parent?.kind === "rest") {
        rests[parent.id] ??= x + SPACE * 0.55;
      }
    } else if (tag === "ellipse" && parent?.kind === "dots") {
      const note = inside("note");
      const head = note && heads[note.id];
      const x = Number(attribute(attributes, "cx"));
      if (head) head.right = Math.max(head.right, x + SPACE * 0.25);
    } else if (tag === "polygon") {
      const numbers =
        attribute(attributes, "points")
          ?.match(/-?\d+(?:\.\d+)?/g)
          ?.map(Number) ?? [];
      for (let i = 1; i < numbers.length; i += 2) reach(numbers[i]);
    }
  }

  const margin = SPACE * 0.3;
  const from = top - margin;
  const height = bottom + margin - from;
  const px = (value: number) => value * scale;
  const py = (value: number) => (value - from) * scale;
  const size = `width="${px(viewWidth * 10)}" height="${px(height)}"`;
  const definitions = raw.slice(raw.indexOf("<defs>"), raw.indexOf("</defs>") + 7);
  const drawing = raw.slice(
    raw.indexOf('<g class="page-margin"'),
    raw.lastIndexOf("</svg>", raw.lastIndexOf("</svg>") - 1),
  );
  return {
    svg:
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" aria-hidden="true" ` +
      `${size} viewBox="0 ${from} ${viewWidth * 10} ${height}" overflow="visible">${definitions}${drawing}</svg>`,
    width: px(viewWidth * 10),
    height: px(height),
    staffTop: py(staffTop),
    staffBottom: py(staffBottom),
    measures: measures.map(({ id, left, start, right }) => ({
      id,
      left: px(left),
      start: px(Math.max(left, start)),
      right: px(right),
    })),
    heads: Object.fromEntries(
      Object.entries(heads).map(([id, head]) => [
        id,
        {
          x: px(head.x),
          y: py(head.y),
          halfWidth: px(head.halfWidth),
          solid: head.solid,
          left: px(head.left),
          right: px(head.right),
        },
      ]),
    ),
    staffOf,
    rests: Object.fromEntries(Object.entries(rests).map(([id, x]) => [id, px(x)])),
  };
}

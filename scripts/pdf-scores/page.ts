// Reads a PDF made by a notation program as shapes: every symbol, line and letter with its exact
// outline and place. A scan has none of these, only a picture.
import * as mupdf from "mupdf";

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Shape extends Box {
  /** The letter, for shapes that come from a font. Music fonts have no useful letters. */
  text: string;
  /** Where the letter stands on its line, and how large its font is. */
  at: Point;
  size: number;
  /** The font it is from: glyphs of one font share a number. */
  font: string;
  filled: boolean;
  /** Width of the pen, 0 for filled shapes. */
  pen: number;
  /** Outlines with the curves cut into straight pieces, y down. */
  outlines: Point[][];
  /** Whether the outline has curves. */
  curved: boolean;
}

export type Point = [x: number, y: number];
type Matrix = [number, number, number, number, number, number];

const CURVE_STEPS = 6;

export function readPages(pdf: Uint8Array): Shape[][] {
  const document = mupdf.Document.openDocument(pdf, "application/pdf");
  return Array.from({ length: document.countPages() }, (_, i) => {
    const page = document.loadPage(i);
    const buffer = new mupdf.Buffer();
    const writer = new mupdf.DocumentWriter(buffer, "svg", "text=path");
    page.run(writer.beginPage(page.getBounds()), mupdf.Matrix.identity);
    writer.endPage();
    writer.close();
    return shapesOf(buffer.asString());
  });
}

/** MuPDF writes flat SVG: glyph outlines in <defs>, then <use> and <path> in drawing order. */
export function shapesOf(svg: string): Shape[] {
  const glyphs = new Map<string, string>();
  const shapes: Shape[] = [];
  const groups: Matrix[] = [];
  let clip = false;
  for (const [tag, name] of svg.matchAll(/<\/?([a-z]\w*)[^>]*>/gi)) {
    if (name === "clipPath") clip = !tag.startsWith("</");
    if (clip) continue;
    if (name === "g") {
      if (tag.startsWith("</")) groups.pop();
      else groups.push(times(groups.at(-1) ?? IDENTITY, matrixOf(attribute(tag, "transform"))));
      continue;
    }
    const matrix = () => times(groups.at(-1) ?? IDENTITY, matrixOf(attribute(tag, "transform")));
    if (name === "path") {
      const id = attribute(tag, "id");
      const d = attribute(tag, "d");
      if (id) glyphs.set(id, d);
      else add(shapes, tag, d, matrix());
    } else if (name === "use") {
      const id = attribute(tag, "xlink:href").slice(1);
      const d = glyphs.get(id);
      if (d) add(shapes, tag, d, matrix(), id.replace(/_[^_]*$/, ""));
    }
  }
  return shapes;
}

function add(shapes: Shape[], tag: string, d: string, matrix: Matrix, font = "") {
  const { outlines, curved } = flatten(d, matrix);
  if (!outlines.length) return;
  const stroke = attribute(tag, "stroke");
  const filled = attribute(tag, "fill") !== "none";
  const colour = filled ? attribute(tag, "fill") : stroke;
  // White shapes hide what is under them and are not music.
  if (/^#f{6}$/i.test(colour)) return;
  const pen =
    Number(attribute(tag, "stroke-width") || 1) * Math.sqrt(Math.abs(determinant(matrix)));
  shapes.push({
    text: decode(attribute(tag, "data-text")),
    at: [matrix[4], matrix[5]],
    size: Math.sqrt(Math.abs(determinant(matrix))),
    font,
    filled,
    pen: filled ? 0 : pen,
    outlines,
    curved,
    ...boxOf(outlines.flat()),
  });
}

export function boxOf(points: readonly Point[]): Box {
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const [x, y] of points) {
    box.x0 = Math.min(box.x0, x);
    box.y0 = Math.min(box.y0, y);
    box.x1 = Math.max(box.x1, x);
    box.y1 = Math.max(box.y1, y);
  }
  return box;
}

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const determinant = ([a, b, c, d]: Matrix) => a * d - b * c;
const times = ([a, b, c, d, e, f]: Matrix, [g, h, i, j, k, l]: Matrix): Matrix => [
  a * g + c * h,
  b * g + d * h,
  a * i + c * j,
  b * i + d * j,
  a * k + c * l + e,
  b * k + d * l + f,
];
const matrixOf = (transform: string): Matrix => {
  const numbers = /matrix\(([^)]*)\)/
    .exec(transform)?.[1]
    .split(/[\s,]+/)
    .map(Number);
  return numbers?.length === 6 ? (numbers as Matrix) : IDENTITY;
};
const attribute = (tag: string, name: string) =>
  new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? "";
const decode = (text: string) =>
  text
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");

function flatten(d: string, [a, b, c, e, f, g]: Matrix) {
  const outlines: Point[][] = [];
  let curved = false;
  let at: Point = [0, 0];
  let start: Point = [0, 0];
  let line: Point[] = [];
  const place = ([x, y]: Point): Point => [a * x + c * y + f, b * x + e * y + g];
  const to = (point: Point) => {
    if (!line.length) line.push(place(at));
    line.push(place(point));
    at = point;
  };
  const finish = () => {
    if (line.length > 1) outlines.push(line);
    line = [];
  };
  for (const [, command, list] of d.matchAll(/([MLHVCSQZmlhvcsqz])([^MLHVCSQZmlhvcsqz]*)/g)) {
    const n = (list.match(/-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/gi) ?? []).map(Number);
    switch (command) {
      case "M":
        finish();
        at = start = [n[0], n[1]];
        for (let i = 2; i < n.length; i += 2) to([n[i], n[i + 1]]);
        break;
      case "L":
        for (let i = 0; i < n.length; i += 2) to([n[i], n[i + 1]]);
        break;
      case "H":
        for (const x of n) to([x, at[1]]);
        break;
      case "V":
        for (const y of n) to([at[0], y]);
        break;
      case "C":
      case "S":
      case "Q": {
        curved = true;
        const size = command === "C" ? 6 : 4;
        for (let i = 0; i < n.length; i += size) {
          const from = at;
          const end: Point = [n[i + size - 2], n[i + size - 1]];
          // MuPDF only shortens a curve when a control point is one of its ends.
          const first: Point = command === "S" ? from : [n[i], n[i + 1]];
          const second: Point =
            command === "C" ? [n[i + 2], n[i + 3]] : command === "S" ? [n[i], n[i + 1]] : first;
          for (let step = 1; step <= CURVE_STEPS; step++) {
            const t = step / CURVE_STEPS;
            const u = 1 - t;
            const along = (k: 0 | 1) =>
              u ** 3 * from[k] +
              3 * u * u * t * first[k] +
              3 * u * t * t * second[k] +
              t ** 3 * end[k];
            to([along(0), along(1)]);
          }
        }
        break;
      }
      case "Z":
      case "z":
        if (line.length) to(start);
        finish();
        at = start;
        break;
      default:
        throw new Error(`Unexpected ${command} in an outline`);
    }
  }
  finish();
  return { outlines, curved };
}

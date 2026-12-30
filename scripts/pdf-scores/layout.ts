// Sorts what is on a page into systems, staves, symbols, lines and words.
import type { Box, Shape } from "./page.ts";
import { isNumbered, numberedName } from "./smufl.ts";
import { rulesOf, stavesOf, type Rule, type Staff } from "./staves.ts";
import { letterOf, nameOf, type Outline, outlineOf } from "./symbols.ts";

export interface Mark extends Box {
  name: string;
  x: number;
  y: number;
}

export interface Words extends Box {
  text: string;
  /** Where the letters stand. */
  y: number;
}

/** A sloping bar over notes, or a curve between them. */
export interface Stroke extends Box {
  /** The height of its middle at `x`. */
  at(x: number): number;
  thickness: number;
}

export interface System {
  staves: Staff[];
  space: number;
}

export interface Layout {
  systems: System[];
  marks: Mark[];
  words: Words[];
  down: Rule[];
  across: Rule[];
  beams: Stroke[];
  curves: Stroke[];
  /** Symbols on a staff that have no name. */
  unknown: Shape[];
}

export class Unreadable extends Error {}

/** The system something between two of them belongs to: the closer one. */
export function systemOf(layout: Layout, { y0, y1 }: Pick<Box, "y0" | "y1">): System {
  const away = ({ staves }: System) =>
    Math.max(staves[0].top - (y0 + y1) / 2, (y0 + y1) / 2 - staves.at(-1)!.bottom, 0);
  return layout.systems.reduce((a, b) => (away(b) < away(a) ? b : a));
}

export function layoutOf(shapes: readonly Shape[]): Layout | null {
  const { across, down } = rulesOf(shapes);
  const staves = stavesOf(across).sort((a, b) => a.top - b.top);
  if (!staves.length) return null;
  const space = staves[0].space;
  const headSize = Math.max(
    0,
    ...shapes
      .filter(isNumbered)
      .flatMap((shape) => (isHead(numberedName(shape)) ? shape.size : [])),
  );
  const named = shapes.map((shape) => {
    if (isNumbered(shape)) {
      const name = numberedName(shape);
      const small = shape.size < 0.85 * headSize;
      if (small && isHead(name)) return { shape, name: "grace", letter: null };
      if (small && name?.startsWith("flag")) return { shape, name: "grace-flag", letter: null };
      return { shape, name, letter: null };
    }
    const outline = symbolOutline(shape, space);
    const name = outline && nameOf(outline);
    return { shape, name, letter: outline && !name ? letterOf(outline) : null };
  });
  const drawn = drawnWords(named, space);

  // A letter o has the outline of a half note, so each font is either for music or for words.
  const fonts = new Map<string, { music: number; words: number }>();
  for (const { shape, name, letter } of named) {
    if (!shape.font) continue;
    const font = fonts.get(shape.font) ?? { music: 0, words: 0 };
    if (letter) font.words++;
    if (name && !/^(dot|digit)/.test(name)) font.music++;
    fonts.set(shape.font, font);
  }
  const forMusic = ({ font, text }: Shape) => {
    const count = fonts.get(font);
    if (!count) return true;
    if (count.music || count.words) return count.music > count.words;
    return !/^[\w.,:;'’\-–]$/.test(text);
  };

  const marks: Mark[] = [];
  const letters: Shape[] = [];
  const beams: Stroke[] = [];
  const curves: Stroke[] = [];
  const unknown: Shape[] = [];
  const onStaff = ({ x0, x1, y0, y1 }: Box, reach: number) =>
    staves.some(
      (staff) =>
        x0 > staff.x0 - space &&
        x1 < staff.x1 + space &&
        (y0 + y1) / 2 > staff.top - reach * space &&
        (y0 + y1) / 2 < staff.bottom + reach * space,
    );
  const heads = new Set<string>();
  for (const { shape, name, letter } of named) {
    if (drawn.letters.has(shape)) continue;
    const width = (shape.x1 - shape.x0) / space;
    const height = (shape.y1 - shape.y0) / space;
    const box = { x0: shape.x0, y0: shape.y0, x1: shape.x1, y1: shape.y1 };
    if (!shape.filled) {
      if (isBeamStroke(shape, space)) beams.push(strokeOf(shape));
      continue;
    }
    if (shape.font && !forMusic(shape)) {
      const text = /^[^\s\ufffd]$/.test(shape.text) ? shape.text : (digitIn(name) ?? letter ?? "");
      if (text) letters.push({ ...shape, text });
      continue;
    }
    if (!name && isBarRest(shape, space, staves, down)) {
      marks.push({ ...box, name: "rest-bar", x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 });
      continue;
    }
    if (name) {
      // Some programs print a head once for each voice that has it.
      const place = `${name} ${Math.round(shape.x0 / space / 0.2)} ${Math.round(shape.y0 / space / 0.2)}`;
      if (name.startsWith("head") && heads.has(place)) continue;
      heads.add(place);
      marks.push({ ...box, name, x: (shape.x0 + shape.x1) / 2, y: (shape.y0 + shape.y1) / 2 });
      continue;
    }
    if (!shape.font && !shape.curved && shape.outlines.length === 1 && width > 0.6) {
      if (isBar(shape, space) && height < 0.75 + width) beams.push(strokeOf(shape));
      continue;
    }
    if (!shape.font && shape.curved && width > 0.7 && height < 8 && isThin(shape, height < width)) {
      curves.push(strokeOf(shape));
      continue;
    }
    if (!shape.font && width < 0.7 && height > 3.5) continue;
    if (
      width < 5 &&
      height < 8 &&
      width > 0.25 &&
      height > 0.25 &&
      onStaff(shape, shape.font ? 3 : 0.5)
    )
      unknown.push(shape);
  }
  return {
    systems: systemsOf(staves, down, marks),
    marks,
    words: [...wordsOf(letters), ...drawn.words],
    down,
    across,
    beams: beams.filter(({ thickness }) => thickness > 0.25 * space && thickness < 0.95 * space),
    curves,
    unknown,
  };
}

const isHead = (name: string | null) => name?.startsWith("head") ?? false;

const digitIn = (name: string | null) => /^digit-(\d)$/.exec(name ?? "")?.[1];

function symbolOutline(shape: Shape, space: number): Outline | null {
  const width = (shape.x1 - shape.x0) / space;
  const height = (shape.y1 - shape.y0) / space;
  if (!shape.filled || width > 6 || width < 0.15 || height < 0.15) return null;
  // Sharps and naturals can be all straight lines, but have more corners than a bar line or beam.
  if (!shape.font && !shape.curved && shape.outlines.flat().length < 10) return null;
  return outlineOf(shape, space);
}

/** A slur is thin all along: a steep one is only told from a symbol by that. */
function isThin(shape: Shape, flat: boolean): boolean {
  if (flat) return true;
  const ink = Array.from(outlineOf(shape, 1).ink).reduce((sum, cell) => sum + Number(cell), 0);
  return ink < 0.22 * 9 * 144;
}

/**
 * Words drawn as bare outlines, like "rit." under a staff: letters in a row on one line. A full
 * stop or an o among them is not a dot or a note.
 */
function drawnWords(
  named: readonly { shape: Shape; name: string | null; letter: string | null }[],
  space: number,
) {
  const row = named
    .filter(
      ({ shape, name, letter }) =>
        !shape.font &&
        shape.filled &&
        shape.curved &&
        shape.y1 - shape.y0 < 2.4 * space &&
        shape.x1 - shape.x0 < 2.2 * space &&
        (name ? /^(dot|digit|head-half)/.test(name) : letter),
    )
    .sort((a, b) => a.shape.x0 - b.shape.x0);
  const lines: (typeof row)[] = [];
  for (const item of row) {
    const line = lines.find((other) => {
      const { shape } = other.at(-1)!;
      const gap = item.shape.x0 - shape.x1;
      const level = Math.max(...other.map((each) => each.shape.y0));
      return (
        gap > -0.5 * space &&
        gap < 0.8 * space &&
        item.shape.y1 > Math.min(level, shape.y0) &&
        Math.abs(item.shape.y1 - shape.y1) < 0.75 * space
      );
    });
    if (line) line.push(item);
    else lines.push([item]);
  }
  // A digit can stand alone, as a finger or the number of an ending.
  const isNumber = (line: typeof row) =>
    /^[1-5]$/.test(line[0].letter ?? "") && line.slice(1).every(({ name }) => name === "dot");
  const words = lines.filter(
    (line) => line.filter(({ letter }) => letter).length > 1 || isNumber(line),
  );
  return {
    letters: new Set(words.flat().map(({ shape }) => shape)),
    words: words.map((line): Words => {
      const at = line.map(({ shape }) => shape);
      return {
        text: line
          .map(({ name, letter }) => letter ?? digitIn(name) ?? (name === "dot" ? "." : "o"))
          .join(""),
        x0: Math.min(...at.map(({ x0 }) => x0)),
        x1: Math.max(...at.map(({ x1 }) => x1)),
        y0: Math.min(...at.map(({ y0 }) => y0)),
        y1: Math.max(...at.map(({ y1 }) => y1)),
        y: at[0].y1,
      };
    }),
  };
}

/** Four corners and upright ends. An accent has more corners. */
function isBar({ outlines: [line], x0, x1 }: Shape, space: number): boolean {
  const ends = [x0, x1].map((end) => line.filter(([x]) => Math.abs(x - end) < 0.12 * space).length);
  return line.length <= 7 && ends[0] + ends[1] >= line.length;
}

/** A whole or half rest can be a plain rectangle. So can a short beam, but that touches a stem. */
function isBarRest(shape: Shape, space: number, staves: readonly Staff[], down: readonly Rule[]) {
  const width = (shape.x1 - shape.x0) / space;
  const height = (shape.y1 - shape.y0) / space;
  if (shape.font || shape.curved || shape.outlines.length !== 1) return false;
  if (width < 0.9 || width > 1.8 || height < 0.35 || height > 0.7) return false;
  if (shape.outlines[0].some(([x]) => Math.min(x - shape.x0, shape.x1 - x) > 0.05 * space))
    return false;
  const onLine = staves.some((staff) =>
    [-1, 0, 1, 2, 3, 4, 5].some((n) => {
      const line = staff.top + n * space;
      return Math.min(Math.abs(shape.y0 - line), Math.abs(shape.y1 - line)) < 0.15 * space;
    }),
  );
  const stem = down.some(
    ({ x0, x1, y0, y1 }) =>
      x1 > shape.x0 - 0.2 * space &&
      x0 < shape.x1 + 0.2 * space &&
      y1 > shape.y0 - 0.2 * space &&
      y0 < shape.y1 + 0.2 * space,
  );
  return onLine && !stem;
}

function isBeamStroke(shape: Shape, space: number) {
  return (
    !shape.curved &&
    shape.pen > 0.3 * space &&
    shape.pen < 0.8 * space &&
    shape.x1 - shape.x0 > 0.6 * space &&
    shape.y1 - shape.y0 < shape.x1 - shape.x0
  );
}

function strokeOf(shape: Shape): Stroke {
  const edges = shape.outlines.flatMap((line) =>
    line.slice(1).map((point, i) => [line[i], point] as const),
  );
  const at = (x: number) => {
    const inside = Math.min(Math.max(x, shape.x0 + 0.01), shape.x1 - 0.01);
    const heights = edges.flatMap(([[ax, ay], [bx, by]]) =>
      ax <= inside !== bx <= inside ? [ay + ((inside - ax) / (bx - ax)) * (by - ay)] : [],
    );
    if (!heights.length) return (shape.y0 + shape.y1) / 2;
    return (Math.min(...heights) + Math.max(...heights)) / 2;
  };
  const middle = (shape.x0 + shape.x1) / 2;
  const heights = edges.flatMap(([[ax, ay], [bx, by]]) =>
    ax <= middle !== bx <= middle ? [ay + ((middle - ax) / (bx - ax)) * (by - ay)] : [],
  );
  const thickness = shape.filled ? Math.max(...heights) - Math.min(...heights) : shape.pen;
  return { x0: shape.x0, x1: shape.x1, y0: shape.y0, y1: shape.y1, at, thickness };
}

/** Staves played together are joined at their left end by a line or a brace. */
function systemsOf(staves: Staff[], down: readonly Rule[], marks: readonly Mark[]): System[] {
  const joins = (a: Staff, b: Staff) => {
    const slack = a.space;
    const spans = ({ y0, y1 }: Box) => y0 < a.top + slack && y1 > b.bottom - slack;
    return down.some((rule) => Math.abs(rule.x0 - a.x0) < slack && spans(rule)) || braced(a, b);
  };
  const braced = (a: Staff, b: Staff) => {
    // Finale draws a brace in two halves.
    const near = (y: number, edge: number) => Math.abs(y - edge) < 2 * a.space;
    const parts = marks.filter(({ name, x }) => name === "brace" && x < a.x0 + a.space);
    return (
      parts.some(({ y0 }) => near(y0, a.top)) &&
      parts.some(({ y1 }) => near(y1, b.bottom)) &&
      !parts.some(({ y0 }) => near(y0, b.top))
    );
  };
  const systems: System[] = [];
  for (const staff of staves) {
    const last = systems.at(-1);
    if (last && joins(last.staves.at(-1)!, staff)) last.staves.push(staff);
    else systems.push({ staves: [staff], space: staff.space });
  }
  return systems;
}

function wordsOf(letters: readonly Shape[]): Words[] {
  const words: Words[] = [];
  let last: Shape | null = null;
  for (const letter of letters) {
    const word = words.at(-1);
    const [x, y] = letter.at;
    if (last && word && Math.abs(last.at[1] - y) < 0.5 && Math.abs(last.size - letter.size) < 0.6) {
      const gap = letter.x0 - last.x1;
      if (gap > -0.4 * letter.size && gap < 0.9 * letter.size && x > last.at[0] - 0.01) {
        word.text += (gap > 0.17 * letter.size ? " " : "") + letter.text;
        word.x1 = Math.max(word.x1, letter.x1);
        word.y0 = Math.min(word.y0, letter.y0);
        word.y1 = Math.max(word.y1, letter.y1);
        last = letter;
        continue;
      }
    }
    words.push({
      text: letter.text,
      x0: letter.x0,
      x1: letter.x1,
      y0: letter.y0,
      y1: letter.y1,
      y,
    });
    last = letter;
  }
  return words;
}

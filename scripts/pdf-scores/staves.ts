// Finds the five-line staves on a page.
import type { Box, Shape } from "./page.ts";

export interface Staff {
  x0: number;
  x1: number;
  /** The top and the bottom line. */
  top: number;
  bottom: number;
  /** From line to line. Everything in music is measured in it. */
  space: number;
}

/** A horizontal or vertical line, drawn with a pen or as a thin box. */
export interface Rule extends Box {
  thickness: number;
}

/** Every straight horizontal or vertical piece. */
export function rulesOf(shapes: readonly Shape[]): { across: Rule[]; down: Rule[] } {
  const across: Rule[] = [];
  const down: Rule[] = [];
  for (const shape of shapes) {
    if (shape.font || shape.curved) continue;
    if (shape.filled) {
      const width = shape.x1 - shape.x0;
      const height = shape.y1 - shape.y0;
      if (shape.outlines.length !== 1 || shape.outlines[0].length > 6) continue;
      if (height < 1.6 && width > 4 * height) across.push({ ...boxed(shape), thickness: height });
      else if (width < 4 && height > 3 * width) down.push({ ...boxed(shape), thickness: width });
      continue;
    }
    for (const line of shape.outlines)
      for (let i = 1; i < line.length; i++) {
        const [ax, ay] = line[i - 1];
        const [bx, by] = line[i];
        const box = {
          x0: Math.min(ax, bx),
          x1: Math.max(ax, bx),
          y0: Math.min(ay, by),
          y1: Math.max(ay, by),
          thickness: shape.pen,
        };
        if (box.y1 - box.y0 < 0.2 && box.x1 > box.x0) across.push(box);
        else if (box.x1 - box.x0 < 0.2 && box.y1 > box.y0) down.push(box);
      }
  }
  return { across, down };
}

const boxed = ({ x0, y0, x1, y1 }: Box): Box => ({ x0, y0, x1, y1 });

export function stavesOf(across: readonly Rule[]): Staff[] {
  const lines = joined(across.filter(({ thickness }) => thickness < 2)).filter(
    ({ x0, x1 }) => x1 - x0 > 25,
  );
  const staves: Staff[] = [];
  const used = new Set<Rule>();
  for (const first of lines) {
    if (used.has(first)) continue;
    const y = middle(first);
    const same = lines.filter(
      (line) =>
        !used.has(line) &&
        middle(line) > y + 1.5 &&
        middle(line) < y + 60 &&
        Math.abs(line.x0 - first.x0) < 2 &&
        Math.abs(line.x1 - first.x1) < 2,
    );
    for (const second of same) {
      const space = middle(second) - y;
      if (space > 14) break;
      const rest = [2, 3, 4].map((n) =>
        same.find((line) => Math.abs(middle(line) - y - n * space) < space * 0.12),
      );
      if (rest.some((line) => !line)) continue;
      const all = [first, second, ...(rest as Rule[])];
      for (const line of all) used.add(line);
      const bottom = middle(all[4]);
      staves.push({ x0: first.x0, x1: first.x1, top: y, bottom, space: (bottom - y) / 4 });
      break;
    }
  }
  // Pictures and logos can hold tiny staves of their own.
  const usual = median(staves.map(({ space }) => space));
  return staves.filter(({ space, x0, x1 }) => space > usual * 0.75 && x1 - x0 > space * 8);
}

const middle = ({ y0, y1 }: Rule) => (y0 + y1) / 2;

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[sorted.length >> 1] : 0;
}

/** Some programs draw a staff line bar by bar. */
function joined(lines: readonly Rule[]): Rule[] {
  const sorted = [...lines].sort((a, b) => middle(a) - middle(b) || a.x0 - b.x0);
  const rows: Rule[][] = [];
  for (const line of sorted) {
    const row = rows.at(-1);
    if (row && middle(line) - middle(row[0]) < 0.35) row.push(line);
    else rows.push([line]);
  }
  return rows.flatMap((row) => {
    const result: Rule[] = [];
    for (const line of row.sort((a, b) => a.x0 - b.x0)) {
      const last = result.at(-1);
      if (last && line.x0 < last.x1 + 0.8) last.x1 = Math.max(last.x1, line.x1);
      else result.push({ ...line });
    }
    return result;
  });
}

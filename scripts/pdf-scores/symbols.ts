// Names a symbol by its outline. Every music font draws its own notehead, but always the same one,
// so each outline has to be named only once: see templates.json.
import { readFileSync } from "node:fs";
import type { Point, Shape } from "./page.ts";

export interface Outline {
  /** Size in staff spaces. */
  width: number;
  height: number;
  /** `GRID` rows of `GRID` cells: how much of each is ink, 0 to 9. */
  ink: string;
}

export interface Template extends Outline {
  name: string;
}

const GRID = 12;
/** Points looked at along each side of a cell. */
const FINE = 3;

export function outlineOf(shape: Shape, space: number): Outline {
  const width = shape.x1 - shape.x0;
  const height = shape.y1 - shape.y0;
  const cells = Array.from<number>({ length: GRID * GRID }).fill(0);
  const edges = shape.outlines.flatMap((line) =>
    line.slice(1).map((b, i) => [line[i], b] as const),
  );
  for (let row = 0; row < GRID * FINE; row++) {
    const y = shape.y0 + ((row + 0.5) / (GRID * FINE)) * height;
    const crossings = crossingsAt(edges, y);
    for (let column = 0; column < GRID * FINE; column++) {
      const x = shape.x0 + ((column + 0.5) / (GRID * FINE)) * width;
      let winding = 0;
      for (const crossing of crossings) if (crossing.x < x) winding += crossing.way;
      if (winding) cells[Math.floor(row / FINE) * GRID + Math.floor(column / FINE)]++;
    }
  }
  return {
    width: round(width / space),
    height: round(height / space),
    ink: cells.map((count) => Math.min(9, count)).join(""),
  };
}

const round = (value: number) => Math.round(value * 100) / 100;

function crossingsAt(edges: readonly (readonly [Point, Point])[], y: number) {
  const crossings: { x: number; way: number }[] = [];
  for (const [[ax, ay], [bx, by]] of edges)
    if (ay <= y !== by <= y)
      crossings.push({ x: ax + ((y - ay) / (by - ay)) * (bx - ax), way: by > ay ? 1 : -1 });
  return crossings;
}

/** 0 for the same outline, about 1 for unrelated ones. */
export function difference(a: Outline, b: Outline): number {
  let ink = 0;
  for (let i = 0; i < a.ink.length; i++) ink += Math.abs(Number(a.ink[i]) - Number(b.ink[i]));
  const size = (p: number, q: number) => Math.abs(Math.log((p + 0.1) / (q + 0.1)));
  return ink / (a.ink.length * 4) + size(a.width, b.width) + size(a.height, b.height);
}

const TEMPLATES_FILE = new URL("templates.json", import.meta.url);
let templates: Template[] | null = null;
const SAME = 0.3;

export function nameOf(outline: Outline): string | null {
  templates ??= JSON.parse(readFileSync(TEMPLATES_FILE, "utf8")) as Template[];
  let best: Template | null = null;
  let least = SAME;
  for (const template of templates) {
    const distance = difference(template, outline);
    if (distance < least) [best, least] = [template, distance];
  }
  return best?.name ?? null;
}

interface Letter {
  letter: string;
  /** Width over height: words come in any size. */
  shape: number;
  ink: string;
}

const LETTERS_FILE = new URL("letters.json", import.meta.url);
let letters: Letter[] | null = null;
const SAME_LETTER = 0.2;

/** The letter or digit with this outline. Many PDFs draw words without saying what they are. */
export function letterOf({ width, height, ink }: Outline): string | null {
  letters ??= JSON.parse(readFileSync(LETTERS_FILE, "utf8")) as Letter[];
  let best: Letter | null = null;
  let least = SAME_LETTER;
  for (const letter of letters) {
    const stretch = Math.abs(Math.log(width / height / letter.shape)) / 2;
    if (stretch > least) continue;
    let apart = 0;
    for (let i = 0; i < ink.length; i++) apart += Math.abs(Number(ink[i]) - Number(letter.ink[i]));
    const distance = apart / (ink.length * 4) + stretch;
    if (distance < least) [best, least] = [letter, distance];
  }
  return best?.letter ?? null;
}

// What building the whole catalogue and adding one more source to it have in common.
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { WebPiece } from "../../lib/library/catalogue.ts";
import type { Level } from "../../lib/lesson/level.ts";
import type { WebCandidate } from "../pdf-scores/convert.ts";
import type { Analysis } from "./analyse.ts";
import { isOldMusic } from "./composers.ts";
import type { Candidate } from "./select.ts";

export const OUT = new URL("../../catalogue/built/", import.meta.url).pathname;
/** Sources added by scripts of your own: a folder for each, by its name, with `picked/` in it. */
export const OTHERS = new URL("../../.catalogue/", import.meta.url).pathname;

/** What was picked from one source, and what the app made of it. */
export function open<T extends Candidate>(folder: string) {
  const read = <R>(name: string) =>
    JSON.parse(readFileSync(join(folder, "picked", name), "utf8")) as R;
  return {
    picked: join(folder, "picked"),
    analysed: new Map(read<Analysis[]>("analysis.json").map((piece) => [piece.id, piece])),
    candidates: read<T[]>("candidates.json"),
  };
}

/** Why a piece would make a poor lesson for one player, if it would. */
export function unfit(piece: Analysis): string | null {
  if (piece.error) return piece.error.replace(/^\w*Error: /, "");
  if (piece.warnings.includes("extra-parts")) return "For more than one player";
  if (piece.unplayable > 0.1) return "Not playable by two hands";
  if (piece.bars < 4) return "Shorter than four bars";
  if (piece.silent > 0.2) return "Not finished";
  return null;
}

export const measured = (piece: Analysis) => ({
  ...(!piece.left && { hand: "right" as const }),
  ...(!piece.right && { hand: "left" as const }),
  bars: piece.bars,
  seconds: piece.seconds,
});

export function webPiece(
  source: WebPiece["source"],
  {
    id,
    title,
    composer,
    arranger,
    page,
    hardest,
    level,
    genres,
    rank,
    estimated,
    held,
  }: WebCandidate,
  piece: Analysis,
  levelOfLoad: (load: number) => Level,
): WebPiece {
  const clear = !held && (composer === "Traditional" || isOldMusic(composer, title));
  return {
    id,
    source,
    title,
    composer,
    arranger,
    level: (level ?? Math.min(levelOfLoad(piece.load), hardest)) as Level,
    ...measured(piece),
    genres: genres ?? [],
    page,
    ...(rank !== undefined && { rank }),
    ...(estimated && { estimated }),
    licence: "manual-check",
    ...(!clear && { check: true as const }),
  };
}

/** The score and cover of every piece kept, by its id. */
export type Files = Map<string, { score: string; cover: string }>;

export function copyFiles(files: Files) {
  for (const kind of ["scores", "covers"]) mkdirSync(join(OUT, kind), { recursive: true });
  for (const [id, { score, cover }] of files) {
    copyFileSync(score, join(OUT, "scores", `${id}.mxl`));
    copyFileSync(cover, join(OUT, "covers", `${id}.svg`));
  }
}

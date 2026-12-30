// Step 3 of the catalogue: keeps the pieces that make a good lesson, tidies their names and writes
// catalogue/built/. Run: node scripts/catalogue/build.ts <PDMX folder> [<PDF sites folder>]
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { CataloguePiece, WebPiece } from "../../lib/library/catalogue.ts";
import type { Level } from "../../lib/lesson/level.ts";
import { openApp } from "../app-modules.ts";
import type { WebCandidate } from "../pdf-scores/convert.ts";
import type { Analysis } from "./analyse.ts";
import { isOldMusic } from "./composers.ts";
import { composerOf, repair, titleOf, withoutComposer } from "./names.ts";
import type { Candidate } from "./select.ts";
import { copyFiles, measured, open, OTHERS, OUT as out, unfit, webPiece } from "./web.ts";

/** The parts of a PDMX metadata file used here. */
interface Metadata {
  data: {
    score: {
      title: string;
      subtitle?: string;
      composer_name?: string;
      artist_name?: string;
      song_name?: string;
      url: string;
      user: { name: string };
      date_created: number;
      hits: number;
      favorite_count: number;
      rating?: { rating: number; count: number };
      complexity?: number;
      license: string;
    };
    genres?: { name: string }[];
  };
}

const { load, close } = await openApp();
const { levelOfLoad } =
  await load<typeof import("../../lib/lesson/level.ts")>("/lib/lesson/level.ts");
await close();

const [pdmx, sites] = process.argv.slice(2).map((folder) => resolve(folder)) as [string, string?];
const read = <T>(path: string) => JSON.parse(readFileSync(path, "utf8")) as T;

const left: Record<string, number> = {};
const leaveOut = (reason: string) => void (left[reason] = (left[reason] ?? 0) + 1);

/** MuseScore's own grade where there is one: 1 beginner, 2 intermediate, 3 advanced. */
function gradeOf(load: number, complexity = 0): Level {
  const estimate = levelOfLoad(load);
  if (complexity === 1) return estimate === 1 ? 1 : 2;
  return complexity === 2 ? 3 : complexity === 3 ? 4 : estimate;
}

const pieces: CataloguePiece[] = [];
/** The score and cover of every piece kept. */
const files = new Map<string, { score: string; cover: string }>();
const seen = new Set<string>();

/** Notes the piece's files and returns what is known of it, or null when it is left out. */
function keep(id: string, mxl: string, picked: string, piece?: Analysis): Analysis | null {
  const reason = piece ? unfit(piece) : "Not analysed";
  // Pieces come in with the best known first, and that copy stays.
  const again = piece && seen.has(piece.fingerprint) && "Same music as another piece";
  if (!piece || reason || again) {
    leaveOut(reason || String(again));
    return null;
  }
  seen.add(piece.fingerprint);
  files.set(id, { score: join(picked, mxl), cover: join(picked, "covers", `${id}.svg`) });
  return piece;
}

const museScore = open<Candidate>(pdmx);
const byViews = museScore.candidates
  .map((candidate) => ({
    ...candidate,
    ...read<Metadata>(join(museScore.picked, candidate.metadata)).data,
  }))
  .sort((a, b) => b.score.hits - a.score.hits);
for (const { id, mxl, conflict, score, genres } of byViews) {
  const piece = keep(id, mxl, museScore.picked, museScore.analysed.get(id));
  if (!piece) continue;

  const composer = composerOf(repair(score.artist_name), repair(score.composer_name));
  const written = titleOf(repair(score.title)) || titleOf(repair(score.song_name)) || piece.title;
  const names = [written, repair(score.song_name), repair(score.composer_name), score.artist_name];
  const traditional = composer === "Traditional";
  const clear = isOldMusic(composer, names.join(" "));
  pieces.push({
    id,
    source: "pdmx",
    title: titleOf(withoutComposer(written, composer, clear || traditional)),
    composer,
    arranger: repair(score.user.name),
    user: Number(/user\/(\d+)/.exec(score.url)?.[1]),
    level: gradeOf(piece.load, score.complexity),
    ...measured(piece),
    views: score.hits,
    favourites: score.favorite_count,
    rating: Math.round((score.rating?.rating ?? 0) * 100) / 100,
    ratings: score.rating?.count ?? 0,
    genres: [...new Set((genres ?? []).map((genre) => genre.name.toLowerCase()))],
    year: new Date(score.date_created * 1000).getUTCFullYear(),
    licence: score.license === "publicdomain" ? "public-domain" : "cc0",
    ...(conflict && { conflict: true as const }),
    // That is only what the uploader wrote: "You Are My Sunshine" and "Glory to Hong Kong" have it too.
    ...(!clear && { check: true as const }),
  });
}

const others = existsSync(OTHERS) ? readdirSync(OTHERS) : [];
const WEB: [WebPiece["source"], string][] = [
  ...others.map((name): [WebPiece["source"], string] => [
    name as WebPiece["source"],
    join(OTHERS, name),
  ]),
  ["gmajor", join(sites ?? "", "gmajor")],
  ["makingmusicfun", join(sites ?? "", "makingmusicfun")],
];
for (const [source, folder] of WEB) {
  if (!existsSync(join(folder, "picked", "analysis.json"))) continue;
  // The same music can come from two places, but not twice from one.
  seen.clear();
  const { picked, analysed, candidates } = open<WebCandidate>(folder);
  for (const candidate of candidates) {
    const piece = keep(candidate.id, candidate.mxl, picked, analysed.get(candidate.id));
    if (piece) pieces.push(webPiece(source, candidate, piece, levelOfLoad));
  }
}

rmSync(out, { recursive: true, force: true });
copyFiles(files);
writeFileSync(join(out, "index.json"), JSON.stringify(pieces));

const count = (test: (piece: CataloguePiece) => unknown) => pieces.filter(test).length;
console.log(`${pieces.length} pieces in the catalogue`);
for (const source of new Set(pieces.map((piece) => piece.source)))
  console.log(`  from ${source}: ${count((piece) => piece.source === source)}`);
console.log(`  licence conflict: ${count((piece) => piece.source === "pdmx" && piece.conflict)}`);
console.log(`  licence needs manual check: ${count((piece) => piece.licence === "manual-check")}`);
console.log(`  copyright to check: ${count((piece) => piece.check)}`);
console.log(
  `  levels 1 to 4: ${[1, 2, 3, 4].map((level) => count((p) => p.level === level)).join(", ")}`,
);
console.log("Left out:", left);

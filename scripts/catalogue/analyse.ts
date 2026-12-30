// Step 2 of the catalogue: takes every picked piece through the app's importer, fingering, lesson
// and engraver, and notes what came out. Run: node scripts/catalogue/analyse.ts <folder>
import { fork } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { openApp } from "../app-modules.ts";
import type { Candidate } from "./select.ts";

export interface Analysis {
  id: string;
  /** Why it cannot be used, if anything went wrong. */
  error?: string;
  title: string;
  composer: string;
  fingerprint: string;
  bars: number;
  seconds: number;
  /** Notes to play, per hand, repeats counted once per pass. */
  left: number;
  right: number;
  /** The raw difficulty the level is cut from. */
  load: number;
  /** Share of moments no single hand can take: more than five keys or wider than a tenth. */
  unplayable: number;
  /** Share of bars in which nothing sounds: high when a piece was never finished. */
  silent: number;
  warnings: string[];
  /** Milliseconds from file to lesson. */
  ms: number;
}

const folder = resolve(process.argv[2]);
const picked = join(folder, "picked");
/** One JSON object per line: a line with only an id says the piece was started. */
const log = (part: number) => join(picked, `analysis-${part}.jsonl`);
const WORKERS = 9;
const part = process.env.CATALOGUE_PART;

if (part === undefined) {
  mkdirSync(join(picked, "covers"), { recursive: true });
  await Promise.all(Array.from({ length: WORKERS }, (_, i) => runPart(i)));
  const results = readLogs();
  const all = readCandidates().flatMap(({ id }) => results.get(id) ?? []);
  writeFileSync(join(picked, "analysis.json"), JSON.stringify(all));
  console.log(`${all.length} analysed, ${all.filter((piece) => piece.error).length} failed`);
} else await analyse(Number(part));

/** Some scores bring the whole process down. It starts again after the one that did. */
async function runPart(part: number): Promise<void> {
  for (;;) {
    const code = await new Promise<number | null>((done) => {
      const child = fork(new URL(import.meta.url), [folder], {
        env: { ...process.env, CATALOGUE_PART: String(part) },
        stdio: ["ignore", "ignore", "ignore", "ipc"],
      });
      child.on("exit", done);
    });
    if (code === 0) return;
  }
}

function readCandidates() {
  return JSON.parse(readFileSync(join(picked, "candidates.json"), "utf8")) as Candidate[];
}

/** From every part: a different choice of pieces deals them out differently. */
function readLogs(): Map<string, Analysis> {
  return new Map(Array.from({ length: WORKERS }, (_, part) => [...readLog(part)]).flat());
}

function readLog(part: number): Map<string, Analysis> {
  const results = new Map<string, Analysis>();
  if (!existsSync(log(part))) return results;
  for (const line of readFileSync(log(part), "utf8").split("\n").filter(Boolean)) {
    const result = JSON.parse(line) as Partial<Analysis> & { id: string };
    const finished = result.fingerprint !== undefined || result.error !== undefined;
    results.set(result.id, (finished ? result : { ...result, error: "Crashed" }) as Analysis);
  }
  return results;
}

async function analyse(part: number) {
  const { load } = await openApp();
  const { importFile } =
    await load<typeof import("../../lib/import/index.ts")>("/lib/import/index.ts");
  const { assignFingering } =
    await load<typeof import("../../lib/fingering/index.ts")>("/lib/fingering/index.ts");
  const { buildLesson } =
    await load<typeof import("../../lib/lesson/index.ts")>("/lib/lesson/index.ts");
  const { analyseBars, loadOf } =
    await load<typeof import("../../lib/lesson/analyse.ts")>("/lib/lesson/analyse.ts");
  const { groupByOnset } =
    await load<typeof import("../../lib/score/time.ts")>("/lib/score/time.ts");
  const { entryFor } =
    await load<typeof import("../../lib/library/summary.ts")>("/lib/library/summary.ts");
  const { loadEngraver } = await load<typeof import("../../components/sheet/load-engraver.ts")>(
    "/components/sheet/load-engraver.ts",
  );
  const { SteadyEngraver } = await load<typeof import("../../components/sheet/steady-engraver.ts")>(
    "/components/sheet/steady-engraver.ts",
  );
  const { coverRequest, coverSvg } = await load<typeof import("../../components/sheet/cover.ts")>(
    "/components/sheet/cover.ts",
  );

  const candidates = readCandidates();
  const done = readLogs();
  const engraver = new SteadyEngraver(loadEngraver);
  for (const [i, { id, mxl }] of candidates.entries()) {
    if (i % WORKERS !== part || done.has(id)) continue;
    appendFileSync(log(part), `${JSON.stringify({ id })}\n`);
    const result: Partial<Analysis> & { id: string } = { id };
    try {
      const start = performance.now();
      const file = readFileSync(join(picked, mxl));
      const piece = await importFile(`${id}.mxl`, new Uint8Array(file).buffer);
      const score = assignFingering(piece.score);
      const entry = entryFor(piece, id, 0);
      const notes = score.notes.filter((note) => !note.grace);
      const hands = (["left", "right"] as const).map((hand) =>
        notes.filter((note) => note.hand === hand),
      );
      const moments = hands.flatMap((hand) => groupByOnset(hand));
      const tooMuch = moments.filter(({ notes }) => {
        const keys = notes.map((note) => note.midi);
        return new Set(keys).size > 5 || Math.max(...keys) - Math.min(...keys) > 16;
      });
      const bars = analyseBars(score);
      const silent = score.measures.filter(
        ({ onset, length }) =>
          !notes.some((note) => note.onset < onset + length && note.onset + note.duration > onset),
      );
      Object.assign(result, {
        title: entry.title,
        composer: entry.composer,
        fingerprint: entry.fingerprint,
        bars: entry.bars,
        seconds: Math.round(entry.seconds),
        left: hands[0].length,
        right: hands[1].length,
        load: Math.round(loadOf(score, bars) * 1000) / 1000,
        unplayable: moments.length ? tooMuch.length / moments.length : 1,
        silent: score.measures.length ? silent.length / score.measures.length : 1,
        warnings: score.warnings.map((warning) => warning.code),
      });
      if (!buildLesson(score).steps.length) throw new Error("The lesson is empty");
      await engraver.engrave({ musicxml: piece.musicxml, width: 1340, height: 330, zoom: 1 });
      result.ms = Math.round(performance.now() - start);
      writeFileSync(
        join(picked, "covers", `${id}.svg`),
        coverSvg(await engraver.engrave(coverRequest(piece.musicxml))),
      );
    } catch (error) {
      result.error = String(error);
    }
    appendFileSync(log(part), `${JSON.stringify(result)}\n`);
  }
  process.exit(0);
}

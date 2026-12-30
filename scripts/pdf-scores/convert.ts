// Step 2 for the two PDF sites: reads every score and keeps those that were understood completely.
// Afterwards each site's folder is laid out like a PDMX one, for scripts/catalogue/analyse.ts.
// Run: node scripts/pdf-scores/convert.ts <folder>
import { fork } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { strToU8, zipSync } from "fflate";
import type { WebPiece } from "../../lib/library/catalogue.ts";
import type { Candidate } from "../catalogue/select.ts";
import { creditsOf } from "./credits.ts";
import { readPdf } from "./read.ts";
import { type Listing, SITES, type SiteName } from "./sites.ts";

export interface WebCandidate extends Candidate {
  source: WebPiece["source"];
  page?: string;
  title: string;
  composer: string;
  arranger: string;
  /** No harder than this, says the site. */
  hardest: number;
  /** The site's own level, where it has the same four. */
  level?: number;
  genres?: string[];
  rank?: number;
  estimated?: true;
  /** The site names someone who holds the rights. */
  held?: true;
}

const folder = resolve(process.argv[2] ?? "");

/** What one process made of its share of the scores. */
interface Share {
  kept: WebCandidate[];
  /** Names by the reason they were left out for. */
  left: Record<string, string[]>;
}

const WORKERS = 8;
const [part, only] = (process.env.CONVERT_PART ?? "").split(" ") as [string, SiteName];
if (part) {
  process.send!(convert(only, Number(part)), () => process.exit(0));
} else {
  for (const source of Object.keys(SITES) as SiteName[]) {
    if (!existsSync(join(folder, source, "list.json"))) continue;
    mkdirSync(join(folder, source, "picked", "mxl"), { recursive: true });
    const shares = await Promise.all(Array.from({ length: WORKERS }, (_, i) => run(source, i)));
    report(source, shares);
  }
}

function run(source: SiteName, part: number) {
  return new Promise<Share>((done, fail) => {
    const child = fork(new URL(import.meta.url), [folder], {
      env: { ...process.env, CONVERT_PART: `${part} ${source}` },
      // The PDF library prints a line for every oddity in a file.
      stdio: ["ignore", "ignore", "ignore", "ipc"],
    });
    child.on("message", (share) => done(share as Share));
    child.on("exit", (code) => code && fail(new Error(`Part ${part} of ${source} stopped`)));
  });
}

function report(source: SiteName, shares: readonly Share[]) {
  const kept = shares.flatMap((share) => share.kept).sort((a, b) => (a.id < b.id ? -1 : 1));
  const left = new Map<string, string[]>();
  for (const [reason, names] of shares.flatMap((share) => Object.entries(share.left)))
    left.set(reason, [...(left.get(reason) ?? []), ...names]);
  const reasons = [...left].sort((a, b) => b[1].length - a[1].length);
  writeFileSync(join(folder, source, "picked", "candidates.json"), JSON.stringify(kept));
  writeFileSync(
    join(folder, source, "left-out.json"),
    JSON.stringify(Object.fromEntries(reasons), null, 2),
  );
  const all = kept.length + reasons.flatMap(([, names]) => names).length;
  console.log(`${source}: ${kept.length} of ${all} scores read completely`);
  for (const [reason, names] of reasons) console.log(`  ${names.length} ${reason}`);
}

function convert(source: SiteName, part: number): Share {
  const site = SITES[source];
  const at = (...parts: string[]) => join(folder, source, ...parts);
  const kept: WebCandidate[] = [];
  const left: Record<string, string[]> = {};
  const listed = JSON.parse(readFileSync(at("list.json"), "utf8")) as Listing[];
  for (const [i, { name, page, level }] of listed.entries()) {
    if (i % WORKERS !== part) continue;
    const leaveOut = (reason: string) => (left[reason] ??= []).push(name);
    try {
      const reading = readPdf(new Uint8Array(readFileSync(at("pdf", `${name}.pdf`))));
      if (reading.doubts.length) {
        leaveOut(reading.doubts[0].replace(/^Bar \d+: /, "").replace(/[\d.]+/g, "n"));
        continue;
      }
      const full = site.title(readFileSync(at("pages", `${name}.html`), "utf8"));
      const { title, composer, arranger } = creditsOf(full, reading.heading, site.arranger);
      const id = `${source}-${name}`;
      const mxl = join("mxl", `${id}.mxl`);
      const files = {
        "META-INF/container.xml": strToU8(
          '<?xml version="1.0"?><container><rootfiles><rootfile full-path="score.musicxml"/></rootfiles></container>',
        ),
        "score.musicxml": strToU8(reading.toXml({ title, composer })),
      };
      writeFileSync(at("picked", mxl), zipSync(files));
      kept.push({
        id,
        mxl,
        metadata: "",
        conflict: false,
        source,
        page,
        title,
        composer,
        arranger,
        hardest: site.hardest[level] ?? 4,
      });
    } catch (error) {
      leaveOut((error as Error).message.replace(/\d+/g, "n"));
    }
  }
  return { kept, left };
}

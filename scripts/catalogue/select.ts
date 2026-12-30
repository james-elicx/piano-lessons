// Step 1 of the catalogue: picks the popular piano pieces out of PDMX and unpacks them.
//
// Put PDMX.csv, metadata.tar.gz and mxl.tar.gz from https://zenodo.org/records/15571083 in a folder
// outside the project (2.3 GB), then run: node scripts/catalogue/select.ts <folder>
import { execFileSync } from "node:child_process";
import { createReadStream, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const folder = resolve(process.argv[2] ?? "");
const MIN_VIEWS = 100;
const MIN_FAVOURITES = 5;

export interface Candidate {
  /** The number in the score's MuseScore address. */
  id: string;
  metadata: string;
  mxl: string;
  conflict: boolean;
}

/** Rows of a CSV file as they are read: quoted fields may hold commas, quotes and line breaks. */
async function* rows(path: string): AsyncGenerator<string[]> {
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let pendingQuote = false;
  for await (const chunk of createReadStream(path, "utf8")) {
    for (const char of chunk as string) {
      if (pendingQuote) {
        pendingQuote = false;
        if (char === '"') {
          field += char;
          continue;
        }
        quoted = false;
      }
      if (quoted) {
        if (char === '"') pendingQuote = true;
        else field += char;
      } else if (char === '"' && !field) quoted = true;
      else if (char === ",") {
        row.push(field);
        field = "";
      } else if (char === "\n") {
        row.push(field.replace(/\r$/, ""));
        yield row;
        row = [];
        field = "";
      } else field += char;
    }
  }
  if (field || row.length) yield [...row, field];
}

const chosen: Candidate[] = [];
let columns: Map<string, number> | null = null;
for await (const row of rows(join(folder, "PDMX.csv"))) {
  if (!columns) {
    columns = new Map(row.map((name, i) => [name, i]));
    continue;
  }
  const at = (name: string) => row[columns!.get(name)!] ?? "";
  // MIDI programs 0 and 1 are the two grand pianos. More than two tracks is not one player.
  if (!/^[01](-[01])?$/.test(at("tracks"))) continue;
  if (at("is_draft") === "True" || at("has_paywall") === "True" || at("mxl") === "NA") continue;
  if (Number(at("n_views")) < MIN_VIEWS && Number(at("n_favorites")) < MIN_FAVOURITES) continue;
  const metadata = at("metadata").replace(/^\.\//, "");
  chosen.push({
    id: metadata.replace(/^.*\/|\.json$/g, ""),
    metadata,
    mxl: at("mxl").replace(/^\.\//, ""),
    conflict: at("license_conflict") === "True",
  });
}

const picked = join(folder, "picked");
mkdirSync(picked, { recursive: true });
writeFileSync(join(picked, "candidates.json"), JSON.stringify(chosen));
for (const kind of ["metadata", "mxl"] as const) {
  const list = join(picked, `${kind}.txt`);
  writeFileSync(list, chosen.map((piece) => piece[kind]).join("\n"));
  execFileSync("tar", ["-xzf", join(folder, `${kind}.tar.gz`), "-C", picked, "-T", list]);
}
console.log(`${chosen.length} pieces unpacked in ${picked}`);

// Step 4 of the catalogue: makes catalogue/upload/, one file per piece with everything that is known
// about it and its picture inside, to upload in the app. Run: node scripts/catalogue/pack.ts
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { unzipSync } from "fflate";
import type { CataloguePiece } from "../../lib/library/catalogue.ts";
import type { ScoreInfo } from "../../lib/library/score-info.ts";
import { openApp } from "../app-modules.ts";
import { OUT } from "./web.ts";

const UPLOAD = new URL("../../catalogue/upload/", import.meta.url).pathname;

const { load, close } = await openApp();
const { packScore, unpackScore } =
  await load<typeof import("../../lib/library/packed.ts")>("/lib/library/packed.ts");
const { isOpenLicence } = await load<typeof import("../../lib/library/catalogue.ts")>(
  "/lib/library/catalogue.ts",
);

/** One folder for each decision there is to make about publishing. */
const folderOf = (piece: CataloguePiece) =>
  isOpenLicence(piece)
    ? "musescore-open-licence"
    : piece.source === "pdmx"
      ? piece.composer === "Traditional" && !piece.conflict
        ? "musescore-traditional"
        : "musescore-to-check"
      : piece.source;

const fileName = ({ title, id }: CataloguePiece) =>
  `${title
    .normalize("NFC")
    .replace(/[^\p{L}\p{N} '&,-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80)} [${id}].mxl`.trim();

/** Nothing may be lost on the way: the packed files are what the pieces are kept in from here on. */
function check(piece: CataloguePiece, original: Uint8Array, packed: Uint8Array, expected: object) {
  const inside = unzipSync(packed);
  for (const [name, bytes] of Object.entries(unzipSync(original)))
    if (!inside[name] || Buffer.compare(bytes, inside[name]) !== 0)
      throw new Error(`${piece.id}: ${name} changed`);
  if (!isDeepStrictEqual(unpackScore(packed), expected))
    throw new Error(`${piece.id}: what is known about it changed`);
}

const pieces = JSON.parse(await readFile(join(OUT, "index.json"), "utf8")) as CataloguePiece[];
await rm(UPLOAD, { recursive: true, force: true });
const counts = new Map<string, number>();
for (const piece of pieces) {
  const { id, title, composer, ...rest } = piece;
  const [mxl, cover] = await Promise.all([
    readFile(join(OUT, "scores", `${id}.mxl`)),
    readFile(join(OUT, "covers", `${id}.svg`), "utf8"),
  ]);
  const packed = {
    title,
    composer,
    info: { ...rest, arranger: rest.arranger.trim(), origin: id } as ScoreInfo,
    cover,
  };
  const file = packScore(mxl, packed);
  check(piece, mxl, file, packed);
  const folder = folderOf(piece);
  if (!counts.has(folder)) await mkdir(join(UPLOAD, folder), { recursive: true });
  counts.set(folder, (counts.get(folder) ?? 0) + 1);
  await writeFile(join(UPLOAD, folder, fileName(piece)), file);
}
console.log(`${pieces.length} pieces in ${UPLOAD}`);
for (const [folder, count] of counts) console.log(`${String(count).padStart(6)}  ${folder}`);
await close();

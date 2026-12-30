// Writes public/starters/covers from the MusicXML next to it. Run: node scripts/starters/covers.ts
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { openApp } from "../app-modules.ts";

const { load, close } = await openApp();
const { STARTERS } = await load<typeof import("../../lib/library/starters.ts")>(
  "/lib/library/starters.ts",
);
const { openingOf } =
  await load<typeof import("../../lib/cover/opening.ts")>("/lib/cover/opening.ts");
const { drawCoverArt } = await load<typeof import("../../lib/cover/draw.ts")>("/lib/cover/draw.ts");

const root = new URL("../../public/", import.meta.url);
mkdirSync(new URL("starters/covers/", root), { recursive: true });
for (const { id, file, composer } of STARTERS) {
  const musicxml = readFileSync(new URL(`.${file}`, root), "utf8");
  writeFileSync(
    new URL(`starters/covers/${id}.svg`, root),
    drawCoverArt(openingOf(musicxml), composer),
  );
}
await close();

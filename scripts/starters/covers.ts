// Writes public/starters/covers from the MusicXML next to it. Run: node scripts/starters/covers.ts
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { openApp } from "../app-modules.ts";

const { load, close } = await openApp();
const { STARTERS } = await load<typeof import("../../lib/library/starters.ts")>(
  "/lib/library/starters.ts",
);
const { importMusicXml } =
  await load<typeof import("../../lib/import/musicxml.ts")>("/lib/import/musicxml.ts");
const { loadEngraver } = await load<typeof import("../../components/sheet/load-engraver.ts")>(
  "/components/sheet/load-engraver.ts",
);
const { coverRequest, coverSvg } = await load<typeof import("../../components/sheet/cover.ts")>(
  "/components/sheet/cover.ts",
);

const root = new URL("../../public/", import.meta.url);
mkdirSync(new URL("starters/covers/", root), { recursive: true });
const engraver = await loadEngraver();
for (const { id, file } of STARTERS) {
  const { musicxml } = importMusicXml(readFileSync(new URL(`.${file}`, root), "utf8"), file);
  const svg = coverSvg(engraver.engrave(coverRequest(musicxml)));
  writeFileSync(new URL(`starters/covers/${id}.svg`, root), svg);
}
await close();

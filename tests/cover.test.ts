// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import { coverRequest, coverSvg } from "@/components/sheet/cover";
import { loadEngraver } from "@/components/sheet/load-engraver";
import { importMusicXml } from "@/lib/import/musicxml";
import { STARTERS } from "@/lib/library/starters";

const draw = async (file: string) => {
  const { musicxml } = importMusicXml(readFileSync(`public${file}`, "utf8"), file);
  return coverSvg((await loadEngraver()).engrave(coverRequest(musicxml)));
};
const glyphs = (svg: string) => svg.match(/<use\b/g)?.length;

test.each(STARTERS)("$id has a cover that matches its music", async ({ id, file }) => {
  const stored = readFileSync(`public/starters/covers/${id}.svg`, "utf8");
  // An <img> shows nothing at all when the SVG is not well-formed XML.
  const parsed = new DOMParser().parseFromString(stored, "image/svg+xml");
  expect(parsed.querySelector("parsererror")).toBeNull();
  expect(stored.length).toBeLessThan(90_000);
  // Stale after a change of the piece? Run: node scripts/starters/covers.ts
  expect(glyphs(stored)).toBe(glyphs(await draw(file)));
});

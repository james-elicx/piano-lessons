// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import { importMusicXml } from "@/lib/import/musicxml";
import { levelOf } from "@/lib/lesson/level";
import { STARTERS } from "@/lib/library/starters";

test.each(STARTERS)("$id: the estimate is close to the level given by hand", ({ file, level }) => {
  const { score } = importMusicXml(readFileSync(`public${file}`, "utf8"), file);
  expect(Math.abs(levelOf(score) - level)).toBeLessThanOrEqual(1);
});

test("a score without bars is not graded as hard", () => {
  const { score } = importMusicXml(readFileSync(`public${STARTERS[0].file}`, "utf8"), "a");
  expect(levelOf({ ...score, measures: [], notes: [] })).toBe(1);
});

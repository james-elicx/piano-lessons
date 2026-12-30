// @vitest-environment jsdom
import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import { assignFingering } from "@/lib/fingering";
import { importMusicXml } from "@/lib/import/musicxml";
import { buildLesson } from "@/lib/lesson";

const files = readdirSync("public/starters").filter((file) => file.endsWith(".musicxml"));

test.each(files)("%s becomes a lesson of a sensible size", (file) => {
  const { score } = importMusicXml(readFileSync(`public/starters/${file}`, "utf8"), file);
  const { sections, steps } = buildLesson(assignFingering(score));
  expect(sections.at(-1)!.endBeat).toBe(score.length);
  expect(steps.length).toBeGreaterThanOrEqual(6);
  expect(steps.length).toBeLessThanOrEqual(45);
  expect(new Set(steps.map((step) => step.id)).size).toBe(steps.length);
  for (const step of steps)
    if (step.mode === "wait") expect(step.instruction).not.toMatch(/\bbeat\b|click|undefined/);
});

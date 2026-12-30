// Step 1 for the two PDF sites: saves the free scores and the pages they are on, one at a time.
// Run: node scripts/pdf-scores/collect.ts <folder>
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { type Listing, SITES } from "./sites.ts";

const folder = resolve(process.argv[2] ?? "");
const PAUSE = 400;

async function get(url: string): Promise<Uint8Array | null> {
  await wait(PAUSE);
  const response = await fetch(url, { headers: { "user-agent": "sheet-music-collector" } });
  // Too many requests, or not wanted: stop instead of asking again.
  if ([401, 403, 429].includes(response.status)) throw new Error(`${response.status} for ${url}`);
  return response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
}

await Promise.all(
  Object.entries(SITES).map(async ([name, site]) => {
    const at = (...parts: string[]) => join(folder, name, ...parts);
    for (const kind of ["pages", "pdf"]) mkdirSync(at(kind), { recursive: true });
    const saved = async (path: string, url: string) => {
      if (!existsSync(path)) {
        const bytes = await get(url);
        if (!bytes) return null;
        writeFileSync(path, bytes);
      }
      return readFileSync(path);
    };
    const index = await saved(at("index"), site.index);
    const found: Listing[] = [];
    const listed = new Map(site.list(String(index)).map((item) => [item.name, item]));
    for (const item of listed.values()) {
      const page = await saved(at("pages", `${item.name}.html`), item.page);
      const href = [...String(page).matchAll(/href="([^"]+\.pdf)"/gi)]
        .map(([, link]) => link.replace(/&amp;/g, "&"))
        .find((link) => site.isScore(link));
      if (!href) continue;
      if (await saved(at("pdf", `${item.name}.pdf`), new URL(href, item.page).href))
        found.push(item);
    }
    writeFileSync(at("list.json"), JSON.stringify(found));
    console.log(`${name}: ${found.length} scores`);
  }),
);

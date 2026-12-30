import { describe, expect, it } from "vite-plus/test";
import { browse, browseItems, NO_FILTERS } from "@/lib/library/browse";
import type { CataloguePiece } from "@/lib/library/catalogue";
import { menuChoices, noneOf, sideChoices } from "@/lib/library/choices";

const piece = (id: string, change: Partial<CataloguePiece>) =>
  ({
    id,
    source: "pdmx",
    title: `Piece ${id}`,
    composer: "Ann",
    arranger: "",
    level: 1,
    bars: 8,
    seconds: 60,
    genres: ["folk"],
    licence: "cc0",
    ...change,
  }) as CataloguePiece;

const items = browseItems(
  [],
  [],
  [
    piece("1", { title: "Waltz" }),
    piece("2", { title: "Sonata", composer: "Ben", level: 4, genres: ["classical"] }),
    piece("3", { source: "upload", title: "March", composer: "Ben", level: 2 }),
    piece("4", { title: "Waltz for two", composer: "Cy", level: 4, conflict: true } as object),
  ],
  new Set(["/api/scores/4/file"]),
);

describe("what there is to choose from", () => {
  it("is only what somebody has", () => {
    const menu = menuChoices(items, NO_FILTERS);
    expect(menu.source).toEqual({ pdmx: 3, own: 1 });
    expect(menu.rights).toEqual({ clear: 3, conflict: 1 });
    expect(menu.level).toEqual({ 1: 1, 2: 1, 4: 2 });
  });

  it("goes together with the other choices, and still has the others of its own", () => {
    const menu = menuChoices(items, { ...NO_FILTERS, level: 4, composer: "Ben" });
    expect(menu.composer).toEqual({ Ben: 1, Cy: 1 });
    expect(menu.level).toEqual({ 2: 1, 4: 1 });
    expect(menu.source).toEqual({ pdmx: 1 });
    expect(menu.kind).toEqual({ sonatas: 1 });
  });

  it("has the number of pieces that a click at the side shows", () => {
    const filters = { ...NO_FILTERS, level: 4 as const, kind: "sonatas" };
    const side = sideChoices(items, filters);
    expect(side).toEqual({
      levels: { 4: 1 },
      kinds: { sonatas: 1, dances: 1 },
      composers: { Ben: 1, Cy: 1 },
      favourites: 1,
      own: 0,
    });
    for (const [kind, count] of Object.entries(side.kinds))
      expect(browse(items, { ...filters, ...noneOf(filters), kind })).toHaveLength(count);
  });

  it("lets go of what somebody added for another choice at the side, but not of a source from the menu", () => {
    const own = { ...NO_FILTERS, source: "own" as const };
    expect(browse(items, own)).toHaveLength(sideChoices(items, NO_FILTERS).own);
    expect(sideChoices(items, own)).toMatchObject({
      own: 1,
      levels: { 2: 1 },
      kinds: { dances: 2 },
    });
    expect(noneOf(own).source).toBeNull();
    expect(noneOf({ ...NO_FILTERS, source: "pdmx" }).source).toBe("pdmx");
  });
});

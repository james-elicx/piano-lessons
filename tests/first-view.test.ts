import { describe, expect, it } from "vite-plus/test";
import { browse, browseItems, countGenres, NO_FILTERS, underWay } from "@/lib/library/browse";
import type { CataloguePiece } from "@/lib/library/catalogue";
import { joinStarts, startOf } from "@/lib/library/first-view";
import { STARTERS } from "@/lib/library/starters";
import type { LibraryEntry } from "@/lib/library/store";

const pieces = (name: string, count: number, change: Partial<CataloguePiece>): CataloguePiece[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `${name}${i}`,
    source: "pdmx",
    title: `${name} ${i}`,
    composer: "",
    arranger: "",
    level: 2,
    bars: 8,
    seconds: 20,
    genres: i % 3 ? ["classical"] : ["folk", "pop"],
    user: 1,
    views: i,
    // Many with the same number, which then keep the order they were added in.
    favourites: (i * 7) % 50,
    rating: 4,
    ratings: 3,
    year: 2020,
    licence: "cc0",
    ...change,
  })) as CataloguePiece[];

const opened = (piece: CataloguePiece): LibraryEntry => ({
  id: piece.id,
  title: piece.title,
  composer: "",
  addedAt: 1,
  lastPractisedAt: 2,
  source: { kind: "score", fileName: `/api/scores/${piece.id}/file` },
  bars: 8,
  seconds: 20,
  progress: 0.5,
});

describe("what comes with the home page", () => {
  const everyones = pieces("public", 700, { public: true });
  const own = pieces("own", 400, {});
  const all = [...everyones, ...own];
  /** One from the front of the list and one that is far down. */
  const entries = [everyones[7], own[0]].map(opened);
  const start = joinStarts([startOf(everyones), startOf(own)], [everyones[7], own[0]]);

  it("begins exactly as the whole list does, so nothing moves when the rest arrives", () => {
    const shown = (catalogue: CataloguePiece[]) => {
      const items = browseItems(entries, STARTERS, catalogue);
      return {
        inProgress: items.filter(underWay),
        shelf: browse(
          items.filter((item) => !underWay(item)),
          NO_FILTERS,
        ).slice(0, 60),
      };
    };
    expect(shown(start.pieces)).toEqual(shown(all));
  });

  it("counts what it leaves out", () => {
    expect(start.pieces.length).toBeLessThan(250);
    expect(new Set(start.pieces.map(({ id }) => id)).size).toBe(start.pieces.length);
    expect(start.total).toBe(1100);
    expect(start.genres).toEqual(countGenres(all));
  });
});

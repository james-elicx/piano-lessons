import { describe, expect, it } from "vite-plus/test";
import { browseItems, underWay } from "@/lib/library/browse";
import type { CataloguePiece } from "@/lib/library/catalogue";
import { joinStarts, startOf } from "@/lib/library/first-view";
import { addCounts, countItems, isExtra, ownRows, ROW_LENGTH, themeRows } from "@/lib/library/rows";
import { STARTERS } from "@/lib/library/starters";
import type { LibraryEntry } from "@/lib/library/store";

const TITLES = [
  "Waltz",
  "Nocturne",
  "Swan Lake",
  "Clair de lune",
  "Study",
  "March",
  "Largo",
  "Air",
];
const COMPOSERS = ["Johann Sebastian Bach", "Ann", "", "Ludwig van Beethoven", "Ben"];

/** All sorts, so that every row has pieces and many fit several rows. */
const pieces = (name: string, count: number, change: Partial<CataloguePiece>): CataloguePiece[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `${name}${i}`,
    source: "pdmx",
    title: i % 3 ? `${TITLES[i % 8]} ${name} ${i}` : TITLES[i % 8],
    composer: COMPOSERS[i % 5],
    arranger: "",
    level: 1 + ((i * 5) % 4),
    ...(i % 7 === 0 && { hand: "right" }),
    bars: 8,
    seconds: 20 + ((i * 13) % 90),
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

const fileOf = ({ id }: CataloguePiece) => `/api/scores/${id}/file`;
const opened = (piece: CataloguePiece): LibraryEntry => ({
  id: piece.id,
  title: piece.title,
  composer: piece.composer,
  addedAt: 1,
  lastPractisedAt: 2,
  source: { kind: "score", fileName: fileOf(piece) },
  bars: 8,
  seconds: piece.seconds,
  progress: 0.5,
});

describe("what comes with the home page", () => {
  const everyones = pieces("public", 700, { public: true });
  const own = pieces("own", 400, {});
  const uploads = pieces("upload", 30, { source: "upload" });
  const mine = [...own, ...uploads];
  const all = [...everyones, ...mine];
  /** From the front of a list and from far down. */
  const practised = [everyones[7], everyones[698], own[0], uploads[29]];
  const liked = [everyones[650], own[399]];
  const start = joinStarts([startOf(everyones), startOf(mine)], [...practised, ...liked]);

  it("has the same rows and numbers as the whole list, so nothing moves when the rest arrives", () => {
    const favourites = new Set(liked.map(fileOf));
    const entries = practised.map(opened);
    const page = (catalogue: CataloguePiece[], whole: boolean) => {
      const items = browseItems(entries, STARTERS, catalogue, favourites);
      const counts = whole
        ? countItems(items)
        : addCounts([start.counts, countItems(items.filter(isExtra))]);
      const rows = [...ownRows(items, favourites), ...themeRows(items, counts)];
      return {
        inProgress: items.filter(underWay),
        // How many uploads there are is only known with all of them.
        rows: rows.map((row) => (row.id === "own" ? { ...row, total: null } : row)),
        counts,
      };
    };
    const whole = page(all, true);
    expect(whole.rows).toHaveLength(10);
    expect(page(start.pieces, false)).toEqual(whole);
  });

  it("leaves most of it for later", () => {
    expect(start.pieces.length).toBeLessThan(400);
    expect(new Set(start.pieces.map(({ id }) => id)).size).toBe(start.pieces.length);
    expect(start.counts.total).toBe(1130);
    expect(start.counts.own).toBe(30);
  });
});

describe("the rows of the home page", () => {
  const items = browseItems([], STARTERS, pieces("p", 300, { public: true }));
  const rows = themeRows(items, countItems(items));

  it("show each piece once, and say how many more there are", () => {
    const shown = rows.flatMap((row) => row.items);
    expect(new Set(shown).size).toBe(shown.length);
    for (const row of rows) {
      expect(row.items.length).toBeLessThanOrEqual(ROW_LENGTH);
      expect(row.total).toBeGreaterThanOrEqual(row.items.length);
    }
  });

  it("have a tune once, however often it was arranged", () => {
    const known = rows.find((row) => row.id === "known")!;
    expect(known.items.filter(({ title }) => title.startsWith("Swan Lake"))).toHaveLength(1);
  });

  it("begin with the favourites, the latest first", () => {
    const keys = [STARTERS[4].file, STARTERS[1].file];
    const marked = browseItems([], STARTERS, [], new Set(keys));
    const [first] = ownRows(marked, new Set(keys));
    expect(first.id).toBe("favourites");
    expect(first.items.map(({ starter }) => starter?.file)).toEqual(keys);
    expect(ownRows(items, new Set())).toEqual([]);
  });
});

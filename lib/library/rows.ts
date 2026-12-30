// The rows of the home page. The server and the browser both work them out, from different amounts of
// the list, so everything here has to give the same for the pieces that are shown.
import { type BrowseItem, favouriteKey, type Filters, popular, searchable } from "./browse";
import { oldFile, scoreIdOf } from "./catalogue";
import type { Tally } from "./choices";
import { kindsOf } from "./kinds";
import { type RowId, ROW_TESTS } from "./row-tests";
import { tuneOf } from "./tunes";

export interface Row {
  id: string;
  title: string;
  items: BrowseItem[];
  /** How many there are behind "See all". */
  total: number;
  /** What "See all" shows. */
  filters: Partial<Filters>;
}

/** How many pieces a row has. "See all" has the others. */
export const ROW_LENGTH = 16;
/** Fewer would look like something is missing. */
const LEAST = 3;

const THEMES: { id: RowId; title: string; filters: Partial<Filters> }[] = [
  { id: "first", title: "Good first pieces", filters: { level: 1 } },
  { id: "known", title: "Tunes you already know", filters: { row: "known" } },
  { id: "short", title: "Under a minute", filters: { row: "short" } },
  { id: "right", title: "Just the right hand", filters: { row: "right" } },
  { id: "lively", title: "Rags, marches and dances", filters: { row: "lively" } },
  { id: "quiet", title: "Slow and quiet", filters: { row: "quiet" } },
  { id: "bach", title: "By J. S. Bach", filters: { composer: "Johann Sebastian Bach" } },
  { id: "hard", title: "Something to work towards", filters: { level: 4 } },
];
export const rowTitle = (id: RowId) => THEMES.find((theme) => theme.id === id)!.title;

/**
 * The most popular first, then the easiest. Never a draw: opening a piece moves it to the front of the
 * list, and that must not change which pieces are in the rows.
 */
function ranking(a: BrowseItem, b: BrowseItem): number {
  const id = ({ catalogue, starter, key }: BrowseItem) => catalogue?.id ?? starter?.id ?? key;
  return popular(a, b) || (a.level ?? 9) - (b.level ?? 9) || (id(a) < id(b) ? -1 : 1);
}

/** The best of each theme. A piece is only in the first row it fits, and a tune only once in a row. */
export function themeRows(items: readonly BrowseItem[], counts: Counts): Row[] {
  const ranked = items.filter(({ source }) => source !== "own").sort(ranking);
  const used = new Set<BrowseItem>();
  return THEMES.map(({ id, title, filters }) => {
    const names = new Set<string>();
    const picked: BrowseItem[] = [];
    for (const item of ranked) {
      if (picked.length === ROW_LENGTH) break;
      if (used.has(item) || !ROW_TESTS[id](item)) continue;
      const tune = tuneOf(item.title);
      const name = tune < 0 ? searchable(item.title) : String(tune);
      if (names.has(name)) continue;
      names.add(name);
      picked.push(item);
      used.add(item);
    }
    return { id, title, items: picked, total: counts.rows[id] ?? 0, filters };
  }).filter((row) => row.items.length >= LEAST);
}

/** What somebody marked, the latest first, and what they added themselves. */
export function ownRows(items: readonly BrowseItem[], favourites: ReadonlySet<string>): Row[] {
  const places = new Map([...favourites].map((key, place) => [key, place]));
  const place = (item: BrowseItem) =>
    places.get(favouriteKey(item)) ?? places.get(oldFile(item.catalogue!) ?? "") ?? 0;
  const marked = items.filter((item) => item.favourite).sort((a, b) => place(a) - place(b));
  const added = items.filter(({ source }) => source === "own").sort(ranking);
  return [
    { id: "favourites", title: "Favourites", all: marked, filters: { favourites: true } },
    { id: "own", title: "Added by you", all: added, filters: { source: "own" as const } },
  ]
    .filter(({ all }) => all.length > 0)
    .map(({ all, ...row }) => ({ ...row, items: all.slice(0, ROW_LENGTH), total: all.length }));
}

/** What the page says about all pieces, also before it has them all. */
export interface Counts {
  total: number;
  /** What this person added. */
  own: number;
  levels: Tally;
  kinds: Tally;
  composers: Tally;
  genres: Tally;
  rows: Tally;
}

export function countItems(items: readonly BrowseItem[]): Counts {
  const counts: Counts = {
    total: items.length,
    own: items.filter(({ source }) => source === "own").length,
    levels: {},
    kinds: {},
    composers: {},
    genres: {},
    rows: {},
  };
  const count = (tally: Tally, name: string | number | undefined) => {
    if (name) tally[name] = (tally[name] ?? 0) + 1;
  };
  for (const item of items) {
    count(counts.levels, item.level);
    count(counts.composers, item.composer);
    for (const kind of kindsOf(item.title)) count(counts.kinds, kind);
    for (const genre of item.catalogue?.genres ?? []) count(counts.genres, genre);
    if (item.source !== "own")
      for (const { id } of THEMES) if (ROW_TESTS[id](item)) count(counts.rows, id);
  }
  return counts;
}

export function addCounts(all: readonly Counts[]): Counts {
  const sum = (pick: (counts: Counts) => Tally) => {
    const tally: Tally = {};
    for (const [name, count] of all.flatMap((counts) => Object.entries(pick(counts))))
      tally[name] = (tally[name] ?? 0) + count;
    return tally;
  };
  return {
    total: all.reduce((total, counts) => total + counts.total, 0),
    own: all.reduce((own, counts) => own + counts.own, 0),
    levels: sum(({ levels }) => levels),
    kinds: sum(({ kinds }) => kinds),
    composers: sum(({ composers }) => composers),
    genres: sum(({ genres }) => genres),
    rows: sum(({ rows }) => rows),
  };
}

/** Not from a list of scores, so the server's counts do not have it. */
export const isExtra = ({ catalogue, entry }: BrowseItem) =>
  !catalogue && !(entry && scoreIdOf(entry.source.fileName));

/** The most common first, for a menu. */
export const byCount = (tally: Tally, least = 1): [name: string, count: number][] =>
  Object.entries(tally)
    .filter(([, count]) => count >= least)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "en"));

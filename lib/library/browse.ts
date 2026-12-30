import type { Level } from "@/lib/lesson/level";
import {
  CATALOGUE_SOURCES,
  type CataloguePiece,
  type CatalogueSource,
  isCatalogueSource,
  type MuseScorePiece,
  oldFile,
  scoreFile,
  siteOf,
} from "./catalogue";
import { kindsOf } from "./kinds";
import { type RowId, ROW_TESTS } from "./row-tests";
import type { Starter } from "./starters";
import type { LibraryEntry } from "./summary";

export type Source = "own" | "shared" | "built-in" | CatalogueSource;

export const SOURCE_NAMES: Record<Source, string> = {
  own: "Added by you",
  /** Public, and not from any of the places below. */
  shared: "Shared",
  "built-in": "Built in",
  ...CATALOGUE_SOURCES,
};

/** Anything that can be learned, wherever it is kept. */
export interface BrowseItem {
  key: string;
  title: string;
  composer: string;
  source: Source;
  level?: Level;
  seconds: number | null;
  favourite: boolean;
  /** Set once it is in the learner's library. */
  entry?: LibraryEntry;
  starter?: Starter;
  catalogue?: CataloguePiece;
}

/** Where a piece is from, as its card says it. For somebody's own file that is what they said themselves. */
export const sourceNameOf = ({ source, catalogue }: Pick<BrowseItem, "source" | "catalogue">) =>
  catalogue?.source === "upload" && catalogue.page ? siteOf(catalogue.page) : SOURCE_NAMES[source];

/** Started and not finished. */
export const underWay = ({ entry }: Pick<BrowseItem, "entry">) =>
  entry !== undefined && entry.lastPractisedAt !== null && entry.progress < 1;

export const RIGHTS = ["clear", "conflict", "check", "manual"] as const;
export type Rights = (typeof RIGHTS)[number];

export const SORTS = [
  "popular",
  "views",
  "rating",
  "easiest",
  "hardest",
  "shortest",
  "title",
] as const;
export type Sort = (typeof SORTS)[number];

export interface Filters {
  text: string;
  level: Level | null;
  /** One of KINDS. */
  kind: string | null;
  composer: string | null;
  /** Everything that belongs in this row of the home page. */
  row: RowId | null;
  genre: string | null;
  source: Source | null;
  rights: Rights | null;
  /** Only the learner's favourites. */
  favourites: boolean;
  sort: Sort;
}

export const NO_FILTERS: Filters = {
  text: "",
  level: null,
  kind: null,
  composer: null,
  row: null,
  genre: null,
  source: null,
  rights: null,
  favourites: false,
  sort: "popular",
};

/** The order does not leave anything out. */
export const isFiltered = (filters: Filters) =>
  Object.values({ ...filters, text: filters.text.trim(), sort: null }).some(Boolean);

/**
 * What a favourite is remembered by. A piece from the catalogue keeps it when it is opened and goes
 * into the library, and when it is deleted from there again.
 */
export const favouriteKey = ({
  entry,
  starter,
  catalogue,
}: Pick<BrowseItem, "entry" | "starter" | "catalogue">): string => {
  if (starter) return starter.file;
  if (catalogue) return scoreFile(catalogue.id);
  const { kind, fileName } = entry!.source;
  return isPublicFile(kind) ? fileName : entry!.id;
};

/** Files with an address, as opposed to a file someone added when the app had no accounts. */
const isPublicFile = (kind: LibraryEntry["source"]["kind"]) =>
  kind === "starter" || kind === "score" || isCatalogueSource(kind);

const sourceOf = (piece: CataloguePiece): Source =>
  piece.source !== "upload" ? piece.source : piece.public ? "shared" : "own";

/** Pieces already opened stand in for the starter or catalogue piece they came from. */
export function browseItems(
  entries: readonly LibraryEntry[],
  starters: readonly Starter[],
  catalogue: readonly CataloguePiece[],
  favourites: ReadonlySet<string> = new Set(),
): BrowseItem[] {
  const marked = (item: Omit<BrowseItem, "favourite">): BrowseItem => ({
    ...item,
    favourite:
      favourites.has(favouriteKey(item)) ||
      (item.catalogue !== undefined && favourites.has(oldFile(item.catalogue) ?? "")),
  });
  const starterByFile = new Map(starters.map((starter) => [starter.file, starter]));
  const catalogueByFile = new Map(
    catalogue.flatMap((piece) => [
      [scoreFile(piece.id), piece] as const,
      [oldFile(piece), piece] as const,
    ]),
  );
  const opened = new Set<Starter | CataloguePiece | undefined>();
  return [
    ...entries.map((entry) => {
      const { kind, fileName } = entry.source;
      const starter = kind === "starter" ? starterByFile.get(fileName) : undefined;
      const piece = starter || !isPublicFile(kind) ? undefined : catalogueByFile.get(fileName);
      opened.add(starter ?? piece);
      return marked({
        key: entry.id,
        title: entry.title,
        composer: entry.composer,
        source:
          kind === "starter"
            ? "built-in"
            : piece
              ? sourceOf(piece)
              : isCatalogueSource(kind)
                ? kind
                : kind === "score"
                  ? "shared"
                  : "own",
        level: starter?.level ?? piece?.level ?? entry.level,
        // The server does not keep it for a starter.
        seconds: entry.seconds || (starter?.seconds ?? null),
        entry,
        starter,
        catalogue: piece,
      });
    }),
    ...starters
      .filter((starter) => !opened.has(starter))
      .map((starter) =>
        marked({
          key: starter.id,
          title: starter.title,
          composer: starter.composer,
          source: "built-in",
          level: starter.level,
          seconds: starter.seconds,
          starter,
        }),
      ),
    ...catalogue
      .filter((piece) => !opened.has(piece))
      .map((piece) =>
        marked({
          key: piece.id,
          title: piece.title,
          composer: piece.composer,
          source: sourceOf(piece),
          level: piece.level,
          seconds: piece.seconds,
          catalogue: piece,
        }),
      ),
  ];
}

export function hasRights({ catalogue }: BrowseItem, rights: Rights): boolean {
  const marks = {
    conflict: catalogue?.source === "pdmx" && Boolean(catalogue.conflict),
    check: Boolean(catalogue?.check),
    manual: catalogue?.licence === "manual-check",
  };
  return rights === "clear" ? !Object.values(marks).some(Boolean) : marks[rights];
}

/** "Fur Elise" finds "Für Elise", and "dvorak" finds "Dvořák". */
export const searchable = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export const browse = (items: readonly BrowseItem[], filters: Filters): BrowseItem[] =>
  matching(items, filters).sort(ORDER[filters.sort]);

/** A new list, in the order they were in. */
export function matching(items: readonly BrowseItem[], filters: Filters): BrowseItem[] {
  const { level, kind, composer, row, genre, source, rights, favourites } = filters;
  const words = searchable(filters.text).split(" ").filter(Boolean);
  return items.filter(
    (item) =>
      (!level || item.level === level) &&
      (!kind || kindsOf(item.title).includes(kind)) &&
      (!composer || item.composer === composer) &&
      (!row || (item.source !== "own" && ROW_TESTS[row](item))) &&
      (!genre || item.catalogue?.genres.includes(genre)) &&
      (!source || item.source === source) &&
      (!rights || hasRights(item, rights)) &&
      (!favourites || item.favourite) &&
      contains(item, words),
  );
}

function contains({ title, composer, catalogue }: BrowseItem, words: string[]) {
  if (!words.length) return true;
  const text = ` ${searchable(`${title} ${composer} ${catalogue?.arranger ?? ""}`)}`;
  // From the start of a word, so "ode" does not find "episode".
  return words.every((word) => text.includes(` ${word}`));
}

type Order = (a: BrowseItem, b: BrowseItem) => number;

/** The learner's own music comes first, then what comes with the app: nobody has voted on those. */
const FIRST: Partial<Record<Source, number>> = { own: 0, "built-in": 1 };
const first = ({ source }: BrowseItem) => FIRST[source] ?? 2;

/** What people on MuseScore did with a piece, if that is where it is from. */
const votes = ({ catalogue }: BrowseItem): MuseScorePiece | null =>
  catalogue?.source === "pdmx" ? catalogue : null;

/**
 * Nobody counted for the sites for teachers. Their pieces go after the well-known scores and before
 * the thousands few people chose, which for beginners is near the front.
 */
const UNCOUNTED = 40;
/** flowkey shows its best known songs first: they are mixed with MuseScore's in the same order. */
const liked = (item: BrowseItem) => {
  const given = votes(item);
  if (given) return given.favourites;
  const rank = item.catalogue?.source === "flowkey" ? item.catalogue.rank : undefined;
  return rank === undefined ? UNCOUNTED : 90_000 / (rank + 10);
};
export const popular: Order = (a, b) => first(a) - first(b) || liked(b) - liked(a);

/** A few perfect votes say less than thousands of good ones, so small counts lean to the average. */
const trusted = (item: BrowseItem) => {
  const given = votes(item);
  return given ? (given.rating * given.ratings + 4.4 * 40) / (given.ratings + 40) : 0;
};

const ORDER: Record<Sort, Order> = {
  popular,
  views: (a, b) => (votes(b)?.views ?? 0) - (votes(a)?.views ?? 0) || popular(a, b),
  rating: (a, b) => trusted(b) - trusted(a) || popular(a, b),
  easiest: (a, b) => (a.level ?? 9) - (b.level ?? 9) || popular(a, b),
  hardest: (a, b) => (b.level ?? 0) - (a.level ?? 0) || popular(a, b),
  shortest: (a, b) => (a.seconds ?? 1e9) - (b.seconds ?? 1e9) || popular(a, b),
  title: (a, b) => a.title.localeCompare(b.title, "en", { numeric: true }),
};

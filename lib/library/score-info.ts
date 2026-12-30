import type { CataloguePiece } from "./catalogue";

type Without<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** What is known about a score besides its names: a column in the database, and part of packed files. */
export type ScoreInfo = Without<
  CataloguePiece,
  "id" | "title" | "composer" | "public" | "revision"
>;

export interface ScoreDetails {
  title: string;
  composer: string;
  info: ScoreInfo;
}

type Unknown = Record<string, unknown>;

const text = (value: unknown, most = 300) =>
  typeof value === "string" ? value.trim().slice(0, most) : "";
const count = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;

/** Only addresses that are safe to put in a link. */
const address = (value: unknown) =>
  /^https?:\/\//i.test(text(value)) && URL.canParse(text(value, 1000)) ? text(value, 1000) : "";

/** Keeps what makes sense of what a file or a browser says. Null when it is no description at all. */
export function readDetails(value: unknown): ScoreDetails | null {
  if (typeof value !== "object" || value === null) return null;
  const { title, composer, info } = value as Unknown;
  const read = readInfo(info);
  return read && text(title) ? { title: text(title), composer: text(composer), info: read } : null;
}

function readInfo(value: unknown): ScoreInfo | null {
  if (typeof value !== "object" || value === null) return null;
  const from = value as Unknown;
  const level = ([1, 2, 3, 4] as const).find((known) => known === from.level);
  if (!level) return null;
  const common = {
    ...(text(from.origin) && { origin: text(from.origin, 100) }),
    arranger: text(from.arranger),
    level,
    ...((from.hand === "left" || from.hand === "right") && { hand: from.hand as "left" | "right" }),
    bars: Math.round(count(from.bars)),
    seconds: Math.round(count(from.seconds)),
    genres: (Array.isArray(from.genres) ? from.genres : [])
      .map((genre) => text(genre, 40))
      .filter(Boolean)
      .slice(0, 20),
    ...(from.check === true && { check: true as const }),
  };
  switch (from.source) {
    case "upload":
      return {
        source: "upload",
        ...common,
        ...(address(from.page) && { page: address(from.page) }),
      };
    case "pdmx":
      return {
        source: "pdmx",
        ...common,
        user: typeof from.user === "number" ? count(from.user) : null,
        views: count(from.views),
        favourites: count(from.favourites),
        rating: count(from.rating),
        ratings: count(from.ratings),
        year: count(from.year),
        licence: from.licence === "public-domain" ? "public-domain" : "cc0",
        ...(from.conflict === true && { conflict: true as const }),
      };
    case "gmajor":
    case "makingmusicfun":
    case "flowkey":
      return {
        source: from.source,
        ...common,
        ...(address(from.page) && { page: address(from.page) }),
        ...(typeof from.rank === "number" && { rank: count(from.rank) }),
        ...(from.estimated === true && { estimated: true as const }),
        licence: "manual-check",
      };
    default:
      return null;
  }
}

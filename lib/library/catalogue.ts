import { COVER_ART, coloursOf } from "@/lib/cover/draw";
import type { Level } from "@/lib/lesson/level";

/** Where scores come from, other than from the person who uploaded them. */
export const CATALOGUE_SOURCES = {
  pdmx: "MuseScore",
  gmajor: "G Major Music Theory",
  makingmusicfun: "Making Music Fun",
  flowkey: "flowkey",
} as const;
export type CatalogueSource = keyof typeof CATALOGUE_SOURCES;

interface Piece {
  id: string;
  /** What it is called where it comes from. On MuseScore, the number in the score's address. */
  origin?: string;
  /** Everyone can see it. Without this it is one of the learner's own uploads. */
  public?: true;
  /** Another one for every newer version that took this piece's place. */
  revision?: string;
  title: string;
  /** "" when nobody is named. */
  composer: string;
  arranger: string;
  level: Level;
  /** Set when only one hand plays: a melody or a lead sheet. */
  hand?: "left" | "right";
  bars: number;
  seconds: number;
  genres: string[];
  /** The composer is modern or unknown, so the music may be protected whatever the licence says. */
  check?: true;
}

/** From PDMX, the public collection of MuseScore's public-domain scores. */
export interface MuseScorePiece extends Piece {
  source: "pdmx";
  /** Who shared it, which is also who arranged it. */
  /** Not known for one in eight. */
  user: number | null;
  /** On MuseScore, when PDMX was collected. */
  views: number;
  favourites: number;
  /** 0 to 5, from `ratings` votes. */
  rating: number;
  ratings: number;
  /** When it was shared. */
  year: number;
  licence: "cc0" | "public-domain";
  /** The licence on MuseScore's page is not the one inside the file. */
  conflict?: true;
}

/**
 * Read from a PDF on a site for teachers by `scripts/pdf-scores/`, or a flowkey song, which the app
 * can show but this repository has no way to get.
 */
export interface WebPiece extends Piece {
  source: "gmajor" | "makingmusicfun" | "flowkey";
  /** The page it was on, if there is one to go to. */
  page?: string;
  /** Its place in the site's own lists, from 0 for what is shown first. */
  rank?: number;
  /** Where the notes stand in the bar was worked out, so some can be wrong. */
  estimated?: true;
  /** The site has terms of its own: someone has to read them, and perhaps ask. */
  licence: "manual-check";
}

/** Somebody's own file. */
export interface UploadedPiece extends Piece {
  source: "upload";
  licence?: undefined;
}

/** A score in the database, see lib/server/scores.ts. */
export type CataloguePiece = MuseScorePiece | WebPiece | UploadedPiece;

export const scoreFile = (id: string) => `/api/scores/${id}/file`;
/** Has everything in it that decides how the picture looks, so it can be kept for good. */
export const scoreCover = (id: string, composer: string, revision?: string) =>
  `/api/scores/${id}/cover?v=${COVER_ART}-${coloursOf(composer)}${revision ? `-${revision}` : ""}`;
/** The other way round. */
export const scoreIdOf = (file: string) =>
  /^\/api\/scores\/([\w-]+)\/file$/.exec(file)?.[1] ?? null;

/** What a piece was called when the catalogue was a folder. Browsers still have pieces from then. */
export const oldFile = ({ origin }: CataloguePiece) =>
  origin ? `/catalogue/scores/${origin}.mxl` : null;

export const pageOf = (piece: CataloguePiece) =>
  piece.source === "pdmx"
    ? piece.user === null
      ? undefined
      : `https://musescore.com/user/${piece.user}/scores/${piece.origin}`
    : piece.source === "upload"
      ? undefined
      : piece.page;

export const isCatalogueSource = (kind: string): kind is CatalogueSource =>
  kind in CATALOGUE_SOURCES;

/** Shared on MuseScore as free for everyone, and nothing speaks against that. */
export const isOpenLicence = (
  piece: Pick<CataloguePiece, "source" | "check"> & { conflict?: true },
) => piece.source === "pdmx" && !piece.check && !piece.conflict;

async function load(url: string): Promise<CataloguePiece[]> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} for ${url}`);
  return response.json();
}

/** What everyone can see, and for someone signed in their own uploads too. */
export async function loadCatalogue(signedIn: boolean): Promise<CataloguePiece[]> {
  const lists = await Promise.all([
    load("/api/catalogue"),
    ...(signedIn ? [load("/api/scores")] : []),
  ]);
  return lists.flat();
}

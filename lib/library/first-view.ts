// What the server puts into the home page, so that the right pieces are there before any script runs.
import { browse, browseItems, countGenres, NO_FILTERS } from "./browse";
import type { CataloguePiece } from "./catalogue";
import type { PieceRow } from "./remote";

/** The pieces a list begins with, and what the page says about all of it. The rest comes after. */
export interface ListStart {
  pieces: CataloguePiece[];
  total: number;
  genres: Record<string, number>;
}

export interface FirstView extends ListStart {
  /** Null for a guest: only their browser knows what they did. */
  mine: { pieces: PieceRow[]; favourites: string[]; reading: unknown } | null;
}

/** The page shows 60. The others stand in for those that are in progress, which have their own place. */
const ENOUGH = 120;

export const startOf = (catalogue: readonly CataloguePiece[]): ListStart => ({
  pieces: browse(browseItems([], [], catalogue), NO_FILTERS)
    .slice(0, ENOUGH)
    .map((item) => item.catalogue!),
  total: catalogue.length,
  genres: countGenres(catalogue),
});

/** `opened` are pieces from anywhere in these lists that have to be there too. */
export function joinStarts(starts: ListStart[], opened: readonly CataloguePiece[]): ListStart {
  const genres: Record<string, number> = {};
  for (const [genre, count] of starts.flatMap((start) => Object.entries(start.genres)))
    genres[genre] = (genres[genre] ?? 0) + count;
  const all = [...starts.flatMap(({ pieces }) => pieces), ...opened];
  return {
    pieces: [...new Map(all.map((piece) => [piece.id, piece])).values()],
    total: starts.reduce((sum, { total }) => sum + total, 0),
    genres,
  };
}

/** Kept for this tab, so a lesson does not undo a search. */
export const SAVED_FILTERS = "piano-lessons-browse";
const GUEST_WAS_HERE = "piano-lessons-here";

/**
 * Runs before the page is painted. The server does not know what a guest did in this browser, nor a
 * search from before a reload. Whoever has either sees the list once it is right: components/library/
 * use-first-view.ts shows it again. app/globals.css does the hiding.
 */
export const HOLD = `try{var d=document.documentElement;if(location.pathname==="/"&&(sessionStorage.getItem("${SAVED_FILTERS}")||!d.dataset.account&&localStorage.getItem("${GUEST_WAS_HERE}")))d.dataset.held=""}catch(e){}`;

/** Whether this browser has anything of a guest that belongs on the home page. */
export function rememberGuest(here: boolean) {
  try {
    if (here) localStorage.setItem(GUEST_WAS_HERE, "1");
    else localStorage.removeItem(GUEST_WAS_HERE);
  } catch {
    // Without storage there is nothing of a guest either.
  }
}

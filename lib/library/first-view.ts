// What the server puts into the home page, so that the right pieces are there before any script runs.
import { browseItems } from "./browse";
import type { CataloguePiece } from "./catalogue";
import type { PieceRow } from "./remote";
import { addCounts, type Counts, countItems, ownRows, themeRows } from "./rows";
import { STARTERS } from "./starters";

/** The pieces in the rows of the home page, and what it says about all of them. The rest comes after. */
export interface ListStart {
  pieces: CataloguePiece[];
  counts: Counts;
}

export interface FirstView extends ListStart {
  /** Null for a guest: only their browser knows what they did. */
  mine: { pieces: PieceRow[]; favourites: string[]; reading: unknown } | null;
}

/** The counts leave out the starters, which the browser has itself. */
export function startOf(catalogue: readonly CataloguePiece[]): ListStart {
  const items = browseItems([], STARTERS, catalogue);
  const counts = countItems(items.filter((item) => item.catalogue));
  const rows = [...ownRows(items, new Set()), ...themeRows(items, counts)];
  return {
    pieces: rows.flatMap((row) => row.items.flatMap((item) => item.catalogue ?? [])),
    counts,
  };
}

/**
 * `more` are pieces from anywhere in these lists that have to be there too. The best of several lists
 * are among the best of each, so the rows are still right.
 */
export function joinStarts(starts: ListStart[], more: readonly CataloguePiece[]): ListStart {
  const all = [...starts.flatMap(({ pieces }) => pieces), ...more];
  return {
    pieces: [...new Map(all.map((piece) => [piece.id, piece])).values()],
    counts: addCounts(starts.map(({ counts }) => counts)),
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

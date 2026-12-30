import type { Account } from "@/lib/account/types";
import type { FirstView } from "@/lib/library/first-view";
import { favouritesOf, piecesOf, preferencesOf } from "./library";
import { visibleStart } from "./scores";

/** Null when the database does not answer: the page then asks for everything itself. */
export async function firstView(account: Account | null): Promise<FirstView | null> {
  try {
    const [start, mine] = await Promise.all([visibleStart(account), account && mineOf(account)]);
    return { ...start, mine };
  } catch (error) {
    console.error("The home page has no pieces", error);
    return null;
  }
}

async function mineOf(account: Account) {
  const [pieces, favourites, { reading }] = await Promise.all([
    piecesOf(account),
    favouritesOf(account),
    preferencesOf(account),
  ]);
  return { pieces, favourites, reading };
}

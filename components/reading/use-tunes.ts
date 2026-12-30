"use client";

import { useEffect, useState } from "react";
import { currentAccount } from "@/lib/account/current";
import { type BrowseItem, browseItems, underWay } from "@/lib/library/browse";
import { type CataloguePiece, loadCatalogue, scoreIdOf } from "@/lib/library/catalogue";
import { readItem } from "@/lib/library/read-item";
import { STARTERS } from "@/lib/library/starters";
import { getFavourites, listPieces } from "@/lib/library/store";
import type { PieceTune } from "@/lib/reading/plan";
import { tunesFrom } from "@/lib/reading/tunes";

/** Enough for variety. Reading a score takes a moment, and someone may have hundreds of favourites. */
const MOST_PIECES = 12;

export interface TunePiece {
  item: BrowseItem;
  tunes: PieceTune[];
}

/** Pieces under way and favourites: the music the learner has chosen, and nothing else. */
async function chosen(): Promise<BrowseItem[]> {
  const [entries, favourites] = await Promise.all([listPieces(), getFavourites()]);
  // The list of thousands is only needed to find a favourite that has not been opened yet.
  const catalogue: CataloguePiece[] = favourites.some(
    (key) => scoreIdOf(key) || key.startsWith("/catalogue/"),
  )
    ? await loadCatalogue(currentAccount() !== null).catch(() => [])
    : [];
  return browseItems(entries, STARTERS, catalogue, new Set(favourites)).filter(
    (item) => item.favourite || underWay(item),
  );
}

function shuffled<T>(list: readonly T[]): T[] {
  const result = [...list];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/** Tunes to read, one piece after the other, so a round can start while the rest are still coming. */
export function useTunes(): { pieces: TunePiece[]; loading: boolean } {
  const [pieces, setPieces] = useState<TunePiece[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let over = false;
    const load = async () => {
      for (const item of shuffled(await chosen()).slice(0, MOST_PIECES)) {
        if (over) return;
        try {
          const { score } = await readItem(item);
          const tunes = tunesFrom(score).map((tune) => ({ ...tune, piece: item.key }));
          if (!over) setPieces((now) => [...now, { item, tunes }]);
        } catch (error) {
          // One piece that cannot be read is no reason to stop.
          console.warn(`No tunes from ${item.title}`, error);
        }
        // Let a key press through between two scores.
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
    };
    void load()
      .catch((error: unknown) => console.warn("No tunes to read", error))
      .finally(() => !over && setLoading(false));
    return () => {
      over = true;
    };
  }, []);
  return { pieces, loading };
}

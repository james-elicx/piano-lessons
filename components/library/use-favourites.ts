"use client";

import { useCallback, useEffect, useState } from "react";
import { useToast } from "@/components/ui/toast";
import { getFavourites, onLibraryChange, saveFavourite } from "@/lib/library/store";

const NONE: ReadonlySet<string> = new Set();

/** Pieces the learner marked, by `favouriteKey`. */
export function useFavourites() {
  const toast = useToast();
  const [favourites, setFavourites] = useState(NONE);

  useEffect(() => {
    const read = () =>
      void getFavourites().then(
        (keys) => setFavourites(new Set(keys)),
        // The library itself says when storage does not work.
        () => {},
      );
    read();
    return onLibraryChange(read);
  }, []);

  const setFavourite = useCallback(
    (key: string, on: boolean) => {
      const show = (marked: boolean) =>
        setFavourites((now) => {
          const next = new Set(now);
          if (marked) next.add(key);
          else next.delete(key);
          return next;
        });
      // The heart fills at once; storage follows.
      show(on);
      saveFavourite(key, on).catch((error: Error) => {
        show(!on);
        toast({ message: error.message });
      });
    },
    [toast],
  );
  return { favourites, setFavourite };
}

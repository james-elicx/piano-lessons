"use client";

import { useCallback, useEffect, useState } from "react";
import { useToast } from "@/components/ui/toast";
import { getFavourites, onLibraryChange, saveFavourite } from "@/lib/library/store";

const NONE: ReadonlySet<string> = new Set();

/** Pieces the learner marked, by `favouriteKey`. `given` is from the server. */
export function useFavourites(given: string[] | null) {
  const toast = useToast();
  const [favourites, setFavourites] = useState(() => (given ? new Set(given) : NONE));
  const [known] = useState(given !== null);

  useEffect(() => {
    const read = () =>
      void getFavourites().then(
        (keys) => setFavourites(new Set(keys)),
        // The library itself says when storage does not work.
        () => {},
      );
    if (!known) read();
    return onLibraryChange(read);
  }, [known]);

  const setFavourite = useCallback(
    (key: string, on: boolean) => {
      const show = (marked: boolean) =>
        setFavourites((now) => {
          const others = [...now].filter((other) => other !== key);
          // The latest is first, as in storage.
          return new Set(marked ? [key, ...others] : others);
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

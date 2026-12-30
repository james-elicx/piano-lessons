"use client";

import { useCallback, useEffect, useState } from "react";
import { currentAccount } from "@/lib/account/current";
import { type CataloguePiece, loadCatalogue } from "@/lib/library/catalogue";
import { scoreChanges } from "@/lib/library/changes";
import type { ListStart } from "@/lib/library/first-view";

/** Kept while the page is open, so coming back from a lesson does not wait for it. */
let loaded: CataloguePiece[] | null = null;
const NOTHING: CataloguePiece[] = [];

/** Begins with what came with the page, and has the rest a moment later. */
export function useCatalogue(start: ListStart | null) {
  const [all, setAll] = useState(loaded);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    loadCatalogue(currentAccount() !== null).then(
      (pieces) => {
        loaded = pieces;
        setAll(pieces);
      },
      (error: unknown) => {
        console.warn("The catalogue did not load", error);
        setFailed(true);
      },
    );
  }, []);
  useEffect(() => {
    if (!loaded) load();
    return scoreChanges.listen(load);
  }, [load]);

  return {
    catalogue: all ?? start?.pieces ?? NOTHING,
    complete: all !== null,
    failed,
    reload: load,
  };
}

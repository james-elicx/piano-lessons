"use client";

import { useCallback, useEffect, useState } from "react";
import { currentAccount } from "@/lib/account/current";
import { type CataloguePiece, loadCatalogue } from "@/lib/library/catalogue";
import { scoreChanges } from "@/lib/library/changes";

/** Kept while the page is open, so coming back from a lesson does not wait for it. */
let loaded: CataloguePiece[] | null = null;
const NONE: CataloguePiece[] = [];

export function useCatalogue() {
  const [catalogue, setCatalogue] = useState(loaded);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    loadCatalogue(currentAccount() !== null).then(
      (pieces) => {
        loaded = pieces;
        setCatalogue(pieces);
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

  return { catalogue: catalogue ?? NONE, failed, reload: load };
}

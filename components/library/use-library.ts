"use client";

import { useCallback, useEffect, useState } from "react";
import { listPieces, onLibraryChange, type LibraryEntry } from "@/lib/library/store";

export type LibraryState =
  | { status: "loading" }
  | { status: "ready"; pieces: LibraryEntry[] }
  | { status: "failed"; message: string };

/** The list of pieces, kept up to date with changes made here and in other tabs. */
export function useLibrary(): { library: LibraryState; reload: () => void } {
  const [library, setLibrary] = useState<LibraryState>({ status: "loading" });

  const reload = useCallback(() => {
    listPieces().then(
      (pieces) => setLibrary({ status: "ready", pieces }),
      (error: Error) => setLibrary({ status: "failed", message: error.message }),
    );
  }, []);

  useEffect(() => {
    reload();
    // Coming back from practice with the browser's Back button can restore an old page as it was.
    const onShow = (event: PageTransitionEvent) => event.persisted && reload();
    window.addEventListener("pageshow", onShow);
    const stop = onLibraryChange(reload);
    return () => {
      window.removeEventListener("pageshow", onShow);
      stop();
    };
  }, [reload]);

  return { library, reload };
}

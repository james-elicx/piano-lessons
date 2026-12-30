"use client";

import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { type Filters, NO_FILTERS } from "@/lib/library/browse";
import { SAVED_FILTERS } from "@/lib/library/first-view";
import { useCameWithPage } from "./use-first-view";

const complete = (filters: unknown): Filters => ({
  ...NO_FILTERS,
  ...(filters as Partial<Filters>),
});

function saved(): Filters {
  try {
    return complete(JSON.parse(sessionStorage.getItem(SAVED_FILTERS) ?? "{}"));
  } catch {
    return NO_FILTERS;
  }
}

function save(filters: Filters) {
  try {
    sessionStorage.setItem(SAVED_FILTERS, JSON.stringify(filters));
  } catch {
    // Without storage the filters last until the next lesson.
  }
}

/** What is being looked for. Stays during a lesson, and "See all" can be left with the Back button. */
export function useFilters() {
  // The server does not know a search from before a reload, so the first render has none either.
  const cameWithPage = useCameWithPage();
  const [filters, setFilters] = useState(() => (cameWithPage ? NO_FILTERS : saved()));
  const [restored, setRestored] = useState(!cameWithPage);
  useLayoutEffect(() => {
    if (restored) return;
    // Someone can type before the page has started, and that must not be lost.
    const typed = document.querySelector<HTMLInputElement>("input[type=search]")?.value;
    const next = typed ? { ...saved(), text: typed } : saved();
    setFilters(next);
    save(next);
    setRestored(true);
  }, [restored]);

  useEffect(() => {
    const back = (event: PopStateEvent) => {
      const { shelf } = (event.state ?? {}) as { shelf?: Filters };
      if (location.pathname !== "/" || !shelf) return;
      setFilters(complete(shelf));
      save(complete(shelf));
    };
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, []);

  /** `step` is for a choice, as opposed to one more letter in the search: Back goes to before it. */
  const change = useCallback((next: Filters, now: Filters, step: boolean) => {
    if (step) {
      history.replaceState({ ...history.state, shelf: now }, "");
      history.pushState({ ...history.state, shelf: next }, "");
    }
    setFilters(next);
    save(next);
  }, []);
  return { filters, restored, change };
}

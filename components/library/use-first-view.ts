"use client";

import { useLayoutEffect, useState, useSyncExternalStore } from "react";

const never = () => () => {};

/**
 * True when this came with the page from the server. Coming back from a lesson it is false: what the
 * server sent then can be from before the lesson.
 */
export function useCameWithPage(): boolean {
  const hydrating = useSyncExternalStore(
    never,
    () => false,
    () => true,
  );
  return useState(hydrating)[0];
}

/** Shows what HOLD in lib/library/first-view.ts hid, once it is right. */
export function useShowWhen(ready: boolean) {
  useLayoutEffect(() => {
    if (ready) delete document.documentElement.dataset.held;
  }, [ready]);
}

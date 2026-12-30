"use client";

import { useEffect, useState } from "react";
import { drawCoverArt } from "@/lib/cover/draw";
import { openingOf } from "@/lib/cover/opening";
import type { BrowseItem } from "@/lib/library/browse";
import { scoreCover, scoreIdOf } from "@/lib/library/catalogue";
import { getPiece } from "@/lib/library/local";

/** Pictures drawn since the page opened, by piece and composer. */
const ready = new Map<string, string>();

/** URL of a picture of how a piece begins. Null until it is there. */
export function useCover({ entry, starter, catalogue, composer }: BrowseItem): string | null {
  const score = catalogue?.id ?? (entry && scoreIdOf(entry.source.fileName));
  const made = starter
    ? `/starters/covers/${starter.id}.svg`
    : score
      ? scoreCover(score, catalogue?.composer ?? composer, catalogue?.revision)
      : null;
  const id = entry?.id;
  const key = `${id} ${composer}`;
  const [, setDone] = useState("");

  useEffect(() => {
    if (made || !id || ready.has(key)) return;
    let current = true;
    void draw(id, composer).then((url) => {
      if (url && !ready.has(key)) ready.set(key, url);
      if (current) setDone(key);
    });
    return () => {
      current = false;
    };
  }, [made, id, key, composer]);

  // The server and a script draw the others. Music only a guest has never leaves their browser.
  return made ?? ready.get(key) ?? null;
}

/** Without a picture the card stays plain, so nothing here is worth an error message. */
async function draw(id: string, composer: string): Promise<string | null> {
  try {
    const piece = await getPiece(id);
    if (!piece) return null;
    const svg = drawCoverArt(openingOf(piece.musicxml), composer);
    return URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  } catch (error) {
    console.warn("No picture for this piece", error);
    return null;
  }
}

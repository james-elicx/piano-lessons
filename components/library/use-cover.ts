"use client";

import { useEffect, useState } from "react";
import { COVER_VERSION } from "@/components/sheet/cover";
import { drawCover } from "@/components/sheet/draw-cover";
import type { BrowseItem } from "@/lib/library/browse";
import { scoreCover, scoreIdOf } from "@/lib/library/catalogue";
import { getCover, getPiece, saveCover } from "@/lib/library/local";

/** Pictures drawn or read since the page opened, by piece. */
const ready = new Map<string, string>();
const underWay = new Map<string, Promise<string | null>>();

/** URL of a picture of the first line of a piece. Null until it is there. */
export function useCover({ entry, starter, catalogue }: BrowseItem): string | null {
  const score = catalogue
    ? catalogue.cover && catalogue.id
    : entry && scoreIdOf(entry.source.fileName);
  const made = starter ? `/starters/covers/${starter.id}.svg` : score ? scoreCover(score) : null;
  const id = entry?.id;
  const [, setDone] = useState("");

  useEffect(() => {
    if (made || !id || ready.has(id)) return;
    let current = true;
    const work = underWay.get(id) ?? draw(id);
    underWay.set(id, work);
    void work.then((url) => {
      underWay.delete(id);
      if (url) ready.set(id, url);
      if (current) setDone(id);
    });
    return () => {
      current = false;
    };
  }, [made, id]);

  // Others have theirs made in advance: by a script, or by the browser that uploaded them.
  return made ?? (id ? (ready.get(id) ?? null) : null);
}

/** Without a picture the page stays blank paper, so nothing here is worth an error message. */
async function draw(id: string): Promise<string | null> {
  try {
    let svg = await getCover(id, COVER_VERSION).catch(() => undefined);
    if (!svg) {
      const piece = await getPiece(id);
      if (!piece) return null;
      svg = await drawCover(piece.musicxml);
      saveCover(id, COVER_VERSION, svg).catch(() => {});
    }
    return URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  } catch (error) {
    console.warn("No picture for this piece", error);
    return null;
  }
}

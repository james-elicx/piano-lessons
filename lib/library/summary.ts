import type { Level } from "@/lib/lesson/level";
import type { ImportedPiece } from "@/lib/score/types";
import { TempoMap } from "@/lib/score/time";
import type { PieceSummary } from "./types";

/** What the store keeps per piece for the list, next to the heavy record. */
export type LibraryEntry = PieceSummary & {
  /** Missing for pieces added before pieces were graded. */
  level?: Level;
};

/** In the browser, where the score itself is kept too. */
export type LocalEntry = LibraryEntry & {
  /** Same notes and engraving give the same value, whatever the file was called. */
  fingerprint: string;
};

/**
 * Titles and export dates are left out: "Song (1).mid" is still the song, and exporting the same
 * score again from MuseScore only changes the date.
 */
export function fingerprintOf(musicxml: string): string {
  return hash(
    musicxml.replace(/<(work-title|movement-title|encoding-date)>[^<]*<\/\1>/g, "").trim(),
  );
}

/** cyrb53 by bryc (public domain). Not for security: crypto.subtle is missing on plain http. */
function hash(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${text.length.toString(36)}-${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
}

export function entryFor(piece: ImportedPiece, id: string, now: number): LocalEntry {
  const { score, source, musicxml } = piece;
  return {
    id,
    title: score.title.trim() || fileTitle(source.fileName),
    composer: score.composer.trim(),
    addedAt: now,
    lastPractisedAt: null,
    source,
    // Printed bars, so the number matches the sheet even when repeats are unrolled.
    bars: new Set(score.measures.map((measure) => measure.sourceIndex)).size,
    seconds: new TempoMap(score.tempos).toSeconds(score.length),
    progress: 0,
    fingerprint: fingerprintOf(musicxml),
  };
}

const fileTitle = (fileName: string) =>
  fileName
    .replace(/^.*\//, "")
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .trim() || "Untitled";

const lastUsed = (entry: PieceSummary) => Math.max(entry.addedAt, entry.lastPractisedAt ?? 0);

/** Most recently used first, so the first one is the piece to continue. */
export const byRecent = (a: PieceSummary, b: PieceSummary) => lastUsed(b) - lastUsed(a);

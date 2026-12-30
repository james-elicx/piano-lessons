import { strFromU8, strToU8, unzipSync, type Zippable, zipSync } from "fflate";
import { readDetails, type ScoreDetails } from "./score-info";

/**
 * A packed score is an ordinary .mxl file that also carries what is known about it and its picture, so
 * one file is all there is to upload. Other programs ignore what they do not know in META-INF.
 */
export interface PackedScore extends ScoreDetails {
  cover: string;
}

const DETAILS = "META-INF/piano-lessons.json";
const COVER = "META-INF/piano-lessons.svg";
/** Far above any real one. */
const MOST_BYTES = 2_000_000;

export function packScore(mxl: Uint8Array, { cover, ...details }: PackedScore): Uint8Array {
  const files: Zippable = {
    ...unzipSync(mxl),
    [DETAILS]: strToU8(JSON.stringify(details)),
    [COVER]: strToU8(cover),
  };
  // The same date every time: the same score then gives the same file, and is not uploaded twice.
  return zipSync(files, { level: 6, mtime: new Date(2020, 0, 1) });
}

/** Null for any other file. */
export function unpackScore(bytes: Uint8Array): PackedScore | null {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return null;
  try {
    const files = unzipSync(bytes, {
      filter: ({ name, originalSize }) =>
        (name === DETAILS || name === COVER) && originalSize < MOST_BYTES,
    });
    if (!files[DETAILS] || !files[COVER]) return null;
    const details = readDetails(JSON.parse(strFromU8(files[DETAILS])));
    return details && { ...details, cover: strFromU8(files[COVER]) };
  } catch {
    return null;
  }
}

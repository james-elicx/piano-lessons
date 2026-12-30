import type { BrowseItem } from "./browse";
import { kindsOf } from "./kinds";
import { tuneOf } from "./tunes";

const QUIET =
  /adagio|largo|lento|andante|gymnop|gnossienne|cygne|the swan\b|\bair\b|raindrop|cheveux de lin|humming|solace|melanchol|m[eé]lodie|melody/i;
const isAny = ({ title }: BrowseItem, kinds: string[]) =>
  kindsOf(title).some((kind) => kinds.includes(kind));

/** Which pieces belong in a row of the home page, see rows.ts. */
export const ROW_TESTS = {
  first: ({ level }) => level === 1,
  // In a version somebody who is learning can get to.
  known: ({ title, level }) => level !== 4 && tuneOf(title) >= 0,
  short: ({ seconds }) => seconds !== null && seconds < 60,
  right: ({ catalogue }) => catalogue?.hand === "right",
  lively: (item) => item.level !== 4 && isAny(item, ["ragtime", "marches", "dances"]),
  quiet: (item) =>
    item.level !== 4 && (QUIET.test(item.title) || isAny(item, ["night", "lullabies"])),
  bach: ({ composer }) => composer === "Johann Sebastian Bach",
  hard: ({ level }) => level === 4,
} satisfies Record<string, (item: BrowseItem) => boolean>;

export type RowId = keyof typeof ROW_TESTS;

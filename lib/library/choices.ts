// What there is to choose from, next to what was chosen already. A choice that finds nothing is not
// offered, and the number beside one is how many pieces it shows.
import { type BrowseItem, type Filters, hasRights, matching, RIGHTS } from "./browse";
import { kindsOf } from "./kinds";

export type Tally = Record<string, number>;

/** At the side the kind, the composer and the favourites are one choice; a level goes with each. */
export const ONLY = {
  kind: null,
  composer: null,
  row: null,
  favourites: false,
} satisfies Partial<Filters>;

const NAMES = {
  level: (item: BrowseItem) => (item.level ? [String(item.level)] : []),
  kind: (item: BrowseItem) => kindsOf(item.title),
  composer: (item: BrowseItem) => (item.composer ? [item.composer] : []),
  genre: (item: BrowseItem) => item.catalogue?.genres ?? [],
  source: (item: BrowseItem) => [item.source],
  rights: (item: BrowseItem) => RIGHTS.filter((rights) => hasRights(item, rights)),
};
export type Choice = keyof typeof NAMES;

function tallyOf(items: readonly BrowseItem[], filters: Filters, choice: Choice): Tally {
  const tally: Tally = {};
  for (const item of matching(items, filters))
    for (const name of NAMES[choice](item)) tally[name] = (tally[name] ?? 0) + 1;
  return tally;
}

/** For the menu, where every choice goes together with all others. */
export function menuChoices(items: readonly BrowseItem[], filters: Filters): Record<Choice, Tally> {
  const without = (choice: Choice) => tallyOf(items, { ...filters, [choice]: null }, choice);
  return {
    level: without("level"),
    kind: without("kind"),
    composer: without("composer"),
    genre: without("genre"),
    source: without("source"),
    rights: without("rights"),
  };
}

export interface SideChoices {
  levels: Tally;
  kinds: Tally;
  composers: Tally;
  favourites: number;
}

export function sideChoices(items: readonly BrowseItem[], filters: Filters): SideChoices {
  const only = { ...filters, ...ONLY };
  return {
    levels: tallyOf(items, { ...filters, level: null, row: null }, "level"),
    kinds: tallyOf(items, only, "kind"),
    composers: tallyOf(items, only, "composer"),
    favourites: matching(items, { ...only, favourites: true }).length,
  };
}

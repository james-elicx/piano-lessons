"use client";

import type { ReactNode } from "react";
import { Icon } from "@/components/ui/icon";
import { type Filters, isFiltered, SOURCE_NAMES } from "@/lib/library/browse";
import { noneOf, type SideChoices, type Tally } from "@/lib/library/choices";
import { KINDS } from "@/lib/library/kinds";
import { byCount, type Counts } from "@/lib/library/rows";
import { type Level, LEVEL_NAMES } from "@/lib/lesson/level";
import { LevelBars } from "./difficulty";
import { shortName } from "./format";

/** More are in the menu beside the search. */
const COMPOSERS = 22;
const LEVELS = [1, 2, 3, 4] as const satisfies readonly Level[];
const number = (count = 0) => count.toLocaleString("en");

export interface Choices {
  filters: Filters;
  /** Of all pieces, which says what comes first. */
  counts: Counts;
  /** How many there are of each next to what is chosen. */
  side: SideChoices;
  /** Changes these and leaves the rest. */
  onChoose: (change: Partial<Filters>) => void;
  onClear: () => void;
}

/** Choosing something again lets go of it. */
export const chooseLevel = (now: Filters, level: Level) => ({
  level: now.level === level ? null : level,
  row: null,
});
export const chooseKind = (now: Filters, kind: string) => ({
  ...noneOf(now),
  kind: now.kind === kind ? null : kind,
});
const chooseComposer = (now: Filters, composer: string) => ({
  ...noneOf(now),
  composer: now.composer === composer ? null : composer,
});
const chooseFavourites = (now: Filters) => ({ ...noneOf(now), favourites: !now.favourites });
const chooseOwn = (now: Filters) => ({
  ...noneOf(now),
  source: now.source === "own" ? null : ("own" as const),
});

export const kindName = (id: string) => KINDS.find((kind) => kind.id === id)?.name ?? id;
/** Those with pieces, in an order that stays the same whatever is chosen. */
const present = (all: Tally, now: Tally, chosen: string | null) =>
  byCount(all)
    .filter(([name]) => now[name] || name === chosen)
    .map(([name]) => ({ name, count: now[name] ?? 0 }));

/** Everything there is, by level, kind and composer. Only where there is room beside the pieces. */
export function Sidebar({ filters, counts, side, onChoose, onClear }: Choices) {
  return (
    <nav
      id="browse"
      aria-label="Browse"
      className="flex flex-col gap-4 px-3 pb-10 text-[14.5px] tabular-nums"
    >
      <div>
        <Choice on={!isFiltered(filters)} count={counts.total} onClick={onClear}>
          <Icon name="grid" size={18} />
          All pieces
        </Choice>
        <Choice
          on={filters.favourites}
          count={side.favourites}
          always
          onClick={() => onChoose(chooseFavourites(filters))}
        >
          <Icon name="heart" size={18} />
          Favourites
        </Choice>
        {/* As on the page itself, only for someone who added something. */}
        {(counts.own > 0 || filters.source === "own") && (
          <Choice
            on={filters.source === "own"}
            count={side.own}
            onClick={() => onChoose(chooseOwn(filters))}
          >
            <Icon name="upload" size={18} />
            {SOURCE_NAMES.own}
          </Choice>
        )}
      </div>
      <Group title="Level">
        {LEVELS.map((level) => (
          <Choice
            key={level}
            on={filters.level === level}
            count={side.levels[level]}
            onClick={() => onChoose(chooseLevel(filters, level))}
          >
            <LevelBars level={level} />
            {LEVEL_NAMES[level - 1]}
          </Choice>
        ))}
      </Group>
      <Group title="Kind of music">
        {present(counts.kinds, side.kinds, filters.kind).map(({ name, count }) => (
          <Choice
            key={name}
            on={filters.kind === name}
            count={count}
            onClick={() => onChoose(chooseKind(filters, name))}
          >
            {kindName(name)}
          </Choice>
        ))}
      </Group>
      <Group title="Composer">
        {present(counts.composers, side.composers, filters.composer)
          .slice(0, COMPOSERS)
          .map(({ name, count }) => (
            <Choice
              key={name}
              on={filters.composer === name}
              count={count}
              onClick={() => onChoose(chooseComposer(filters, name))}
            >
              {shortName(name)}
            </Choice>
          ))}
      </Group>
    </nav>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={title}>
      <h2 className="mb-1 px-2.5 text-[13px] font-semibold text-soft">{title}</h2>
      {children}
    </div>
  );
}

function Choice({
  on,
  count = 0,
  always = false,
  onClick,
  children,
}: {
  on: boolean;
  count: number | undefined;
  /** It can be chosen without any, and then says how to get some. */
  always?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={!on && count === 0 && !always}
      onClick={onClick}
      className="flex h-8.5 w-full items-center gap-2.5 rounded-lg px-2.5 text-start text-ink/90 -outline-offset-2 hover:bg-panel aria-pressed:bg-raised aria-pressed:font-semibold aria-pressed:text-ink disabled:pointer-events-none disabled:opacity-45 pointer-coarse:h-11"
    >
      <span className="flex min-w-0 flex-1 items-center gap-2.5 truncate">{children}</span>
      <span className="text-[13px] font-normal text-soft">{number(count)}</span>
    </button>
  );
}

const CHIP =
  "flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-panel px-3.5 text-sm font-medium whitespace-nowrap active:bg-raised";

/** The same choices where there is no room for a sidebar. */
export function QuickChoices({ filters, counts, onChoose }: Choices) {
  return (
    <div className="flex flex-col gap-3 lg:hidden">
      <div role="group" aria-label="Level" className="grid grid-cols-4 gap-1.5 sm:gap-3">
        {LEVELS.map((level) => (
          <button
            key={level}
            type="button"
            onClick={() => onChoose(chooseLevel(filters, level))}
            className="flex min-w-0 flex-col items-center gap-0.5 rounded-xl bg-raised py-2 tabular-nums"
          >
            <LevelBars level={level} />
            <span className="text-[12.5px] font-semibold tracking-tight">
              {LEVEL_NAMES[level - 1]}
            </span>
            <span className="text-[12.5px] leading-none text-soft">
              {number(counts.levels[level])}
            </span>
          </button>
        ))}
      </div>
      <div
        role="group"
        aria-label="Kind of music"
        className="-mx-4 flex gap-2 overflow-x-auto px-4 py-0.5 [scrollbar-width:none] *:h-9 sm:-mx-1.5 sm:px-1.5 pointer-coarse:*:h-10"
      >
        {byCount(counts.kinds).map(([id]) => (
          <button
            key={id}
            type="button"
            onClick={() => onChoose(chooseKind(filters, id))}
            className={CHIP}
          >
            {kindName(id)}
          </button>
        ))}
      </div>
    </div>
  );
}

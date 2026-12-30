"use client";

import { Button } from "@/components/ui/button";
import { SearchField, Select } from "@/components/ui/controls";
import {
  type Filters,
  isFiltered,
  NO_FILTERS,
  type Source,
  SOURCE_NAMES,
} from "@/lib/library/browse";
import { type Level, LEVEL_NAMES } from "@/lib/lesson/level";
import { genreName } from "./format";

const ANY = "";
const or = <T extends string>(value: T | typeof ANY): T | null => value || null;

const SOURCES: { value: Source | typeof ANY; label: string }[] = [
  { value: ANY, label: "All sources" },
  ...(Object.keys(SOURCE_NAMES) as Source[]).map((value) => ({
    value,
    label: value === "pdmx" ? "MuseScore (PDMX)" : SOURCE_NAMES[value],
  })),
];

const RIGHTS = [
  { value: ANY, label: "Any licence" },
  { value: "clear", label: "Looks clear" },
  { value: "conflict", label: "Licence conflict" },
  { value: "check", label: "Copyright to check" },
  { value: "manual", label: "Needs manual check" },
] as const;

const SORTS = [
  { value: "popular", label: "Most popular" },
  { value: "views", label: "Most viewed" },
  { value: "rating", label: "Best rated" },
  { value: "easiest", label: "Easiest first" },
  { value: "hardest", label: "Hardest first" },
  { value: "shortest", label: "Shortest first" },
  { value: "title", label: "Title A to Z" },
] as const;

const LEVELS = [
  { value: ANY, label: "All levels" },
  ...LEVEL_NAMES.map((label, i) => ({ value: String(i + 1), label })),
];

export function FilterBar({
  filters,
  genres,
  onChange,
}: {
  filters: Filters;
  genres: string[];
  onChange: (filters: Filters) => void;
}) {
  const set = (change: Partial<Filters>) => onChange({ ...filters, ...change });
  return (
    <search className="mb-5 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
      <SearchField
        label="Search titles and composers"
        value={filters.text}
        onChange={(text) => set({ text })}
        className="col-span-2 sm:min-w-56 sm:flex-1 lg:max-w-80"
      />
      <Select
        label="Difficulty"
        value={String(filters.level ?? ANY)}
        options={LEVELS}
        onChange={(level) => set({ level: level ? (Number(level) as Level) : null })}
      />
      {genres.length > 0 && (
        <Select
          label="Genre"
          value={filters.genre ?? ANY}
          options={[
            { value: ANY, label: "All genres" },
            ...genres.map((genre) => ({ value: genre, label: genreName(genre) })),
          ]}
          onChange={(genre) => set({ genre: or(genre) })}
          className="sm:max-w-36"
        />
      )}
      <Select
        label="Source"
        value={filters.source ?? ANY}
        options={SOURCES}
        onChange={(source) => set({ source: or(source) })}
        className="sm:max-w-36"
      />
      <Select
        label="Licence"
        value={filters.rights ?? ANY}
        options={RIGHTS}
        onChange={(rights) => set({ rights: or(rights) })}
        className="sm:max-w-36"
      />
      <Button
        icon="heart"
        aria-pressed={filters.favourites}
        onClick={() => set({ favourites: !filters.favourites })}
        className="aria-pressed:[&_svg]:fill-current"
      >
        Favourites
      </Button>
      {isFiltered(filters) && (
        <Button
          variant="quiet"
          onClick={() => onChange({ ...NO_FILTERS, sort: filters.sort })}
          className="max-sm:order-last max-sm:col-span-2"
        >
          Clear
        </Button>
      )}
      <Select
        label="Sort by"
        value={filters.sort}
        options={SORTS}
        onChange={(sort) => set({ sort })}
        className="sm:ml-auto"
      />
    </search>
  );
}

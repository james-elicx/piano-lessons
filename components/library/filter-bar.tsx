"use client";

import { Button } from "@/components/ui/button";
import { SearchField, Select } from "@/components/ui/controls";
import { Icon } from "@/components/ui/icon";
import { Popover } from "@/components/ui/popover";
import { type Source, SOURCE_NAMES } from "@/lib/library/browse";
import { byCount } from "@/lib/library/rows";
import { type Level, LEVEL_NAMES } from "@/lib/lesson/level";
import { genreName, shortName } from "./format";
import { type Choices, kindsIn } from "./sidebar";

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
/** A genre with fewer pieces says little. */
const LEAST_IN_GENRE = 10;

/** The search, and a menu with everything the sidebar has no room for. */
export function FilterBar({
  filters,
  counts,
  onChoose,
  onSearch,
}: Choices & { onSearch: (text: string) => void }) {
  const genres = byCount(counts.genres, LEAST_IN_GENRE);
  const inMenu = [filters.genre, filters.source, filters.rights].filter(Boolean).length;
  const sort = (className: string) => (
    <Select
      label="Sort by"
      value={filters.sort}
      options={SORTS}
      onChange={(value) => onChoose({ sort: value })}
      className={className}
    />
  );
  return (
    <search className="flex min-w-0 items-center gap-1.5 max-lg:order-last max-lg:w-full sm:gap-2 lg:flex-1">
      <SearchField
        label="Search titles and composers"
        value={filters.text}
        onChange={onSearch}
        className="min-w-0 flex-1 lg:max-w-80"
      />
      <Popover
        label="More filters"
        align="end"
        className="w-72 p-4"
        trigger={(props) => (
          <Button
            {...props}
            variant="quiet"
            aria-label={inMenu ? `More filters, ${inMenu} on` : "More filters"}
            className={`px-2.5! max-xl:bg-raised ${inMenu ? "text-ink!" : ""}`}
          >
            <Icon name="sliders" size={18} />
            <span className="max-xl:hidden">Genre, source, licence</span>
            {inMenu > 0 && (
              <span className="grid size-5 place-items-center rounded-full bg-ink text-xs font-semibold text-room">
                {inMenu}
              </span>
            )}
          </Button>
        )}
      >
        <div className="flex flex-col gap-2.5">
          <Select
            label="Difficulty"
            value={String(filters.level ?? ANY)}
            options={LEVELS}
            onChange={(level) => onChoose({ level: level ? (Number(level) as Level) : null })}
            className="lg:hidden"
          />
          <Select
            label="Kind of music"
            value={filters.kind ?? ANY}
            options={[
              { value: ANY, label: "All kinds of music" },
              ...kindsIn(counts).map(({ id, name }) => ({ value: id, label: name })),
            ]}
            onChange={(kind) => onChoose({ kind: or(kind) })}
            className="lg:hidden"
          />
          <Select
            label="Composer"
            value={filters.composer ?? ANY}
            options={[
              { value: ANY, label: "All composers" },
              ...byCount(counts.composers)
                .map(([name, count]) => ({ value: name, label: `${shortName(name)} (${count})` }))
                .sort((a, b) => a.value.localeCompare(b.value, "en")),
            ]}
            onChange={(composer) => onChoose({ composer: or(composer) })}
          />
          {genres.length > 0 && (
            <Select
              label="Genre"
              value={filters.genre ?? ANY}
              options={[
                { value: ANY, label: "All genres" },
                ...genres.map(([genre]) => ({ value: genre, label: genreName(genre) })),
              ]}
              onChange={(genre) => onChoose({ genre: or(genre) })}
            />
          )}
          <Select
            label="Source"
            value={filters.source ?? ANY}
            options={SOURCES}
            onChange={(source) => onChoose({ source: or(source) })}
          />
          <Select
            label="Licence"
            value={filters.rights ?? ANY}
            options={RIGHTS}
            onChange={(rights) => onChoose({ rights: or(rights) })}
          />
          {sort("md:hidden")}
        </div>
      </Popover>
      {sort("max-md:hidden")}
    </search>
  );
}

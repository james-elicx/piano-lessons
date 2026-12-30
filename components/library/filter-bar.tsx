"use client";

import { Button } from "@/components/ui/button";
import { SearchField, Select } from "@/components/ui/controls";
import { Icon } from "@/components/ui/icon";
import { Popover } from "@/components/ui/popover";
import { type Filters, RIGHTS, type Rights, type Source, SOURCE_NAMES } from "@/lib/library/browse";
import type { Choice, Tally } from "@/lib/library/choices";
import { byCount } from "@/lib/library/rows";
import { LEVEL_NAMES } from "@/lib/lesson/level";
import { genreName, shortName } from "./format";
import { kindName } from "./sidebar";

const ANY = "";
const or = <T extends string>(value: T | typeof ANY): T | null => value || null;

const RIGHTS_NAMES: Record<Rights, string> = {
  clear: "Looks clear",
  conflict: "Licence conflict",
  check: "Copyright to check",
  manual: "Needs manual check",
};

const SORTS = [
  { value: "popular", label: "Most popular" },
  { value: "views", label: "Most viewed" },
  { value: "rating", label: "Best rated" },
  { value: "easiest", label: "Easiest first" },
  { value: "hardest", label: "Hardest first" },
  { value: "shortest", label: "Shortest first" },
  { value: "title", label: "Title A to Z" },
] as const;

/** A genre with fewer pieces says little. */
const LEAST_IN_GENRE = 10;

/** The search, and a menu with everything the sidebar has no room for. */
export function FilterBar({
  filters,
  everything,
  menu,
  onChoose,
  onSearch,
}: {
  filters: Filters;
  /** How many there are of each without any filter. */
  everything: Record<Choice, Tally>;
  /** How many there are of each next to the other choices. */
  menu: Record<Choice, Tally>;
  onChoose: (change: Partial<Filters>) => void;
  onSearch: (text: string) => void;
}) {
  /**
   * The choices with pieces. Nothing where there never is more than one, as that would not change
   * anything, but it stays when only the other filters leave one.
   */
  const select = <T extends string>(
    choice: Choice,
    label: string,
    any: string,
    names: readonly T[],
    nameOf: (name: T) => string,
    className?: string,
  ) => {
    const chosen = filters[choice] === null ? ANY : (String(filters[choice]) as T);
    const tally = menu[choice];
    if (names.filter((name) => everything[choice][name]).length < 2 && !chosen) return null;
    const there = names.filter((name) => tally[name] || name === chosen);
    return (
      <Select<T | typeof ANY>
        label={label}
        value={chosen}
        options={[
          { value: ANY, label: any },
          ...there.map((value) => ({
            value,
            label: `${nameOf(value)} (${(tally[value] ?? 0).toLocaleString("en")})`,
          })),
        ]}
        onChange={(value) =>
          onChoose({ [choice]: choice === "level" && value ? Number(value) : or(value) })
        }
        className={className}
      />
    );
  };
  // What somebody added themselves is a choice at the side.
  const source = filters.source !== "own" && filters.source;
  const inMenu = [filters.genre, source, filters.rights].filter(Boolean).length;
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
            <span className="max-xl:hidden">More filters</span>
            {inMenu > 0 && (
              <span className="grid size-5 place-items-center rounded-full bg-ink text-xs font-semibold text-room">
                {inMenu}
              </span>
            )}
          </Button>
        )}
      >
        <div className="flex flex-col gap-2.5">
          {select(
            "level",
            "Difficulty",
            "All levels",
            ["1", "2", "3", "4"],
            (level) => LEVEL_NAMES[Number(level) - 1],
            "lg:hidden",
          )}
          {select(
            "kind",
            "Kind of music",
            "All kinds of music",
            byCount(everything.kind).map(([kind]) => kind),
            kindName,
            "lg:hidden",
          )}
          {select(
            "composer",
            "Composer",
            "All composers",
            Object.keys(everything.composer).sort((a, b) => a.localeCompare(b, "en")),
            shortName,
          )}
          {select(
            "genre",
            "Genre",
            "All genres",
            byCount(everything.genre, LEAST_IN_GENRE).map(([genre]) => genre),
            genreName,
          )}
          {select(
            "source",
            "Source",
            "All sources",
            Object.keys(SOURCE_NAMES) as Source[],
            (source) => (source === "pdmx" ? "MuseScore (PDMX)" : SOURCE_NAMES[source]),
          )}
          {select("rights", "Licence", "Any licence", RIGHTS, (rights) => RIGHTS_NAMES[rights])}
          {sort("md:hidden")}
        </div>
      </Popover>
      {sort("max-md:hidden")}
    </search>
  );
}

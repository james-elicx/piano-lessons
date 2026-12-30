"use client";

import { type ReactNode, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import type { Account } from "@/lib/account/types";
import { appAudio } from "@/lib/audio/app-audio";
import { LEVEL_NAMES } from "@/lib/lesson/level";
import {
  browse,
  type BrowseItem,
  browseItems,
  favouriteKey,
  type Filters,
  isFiltered,
  NO_FILTERS,
  SOURCE_NAMES,
  underWay,
} from "@/lib/library/browse";
import { oldFile } from "@/lib/library/catalogue";
import type { ListStart } from "@/lib/library/first-view";
import { menuChoices, type SideChoices, sideChoices } from "@/lib/library/choices";
import { KINDS } from "@/lib/library/kinds";
import { addCounts, countItems, isExtra, ownRows, rowTitle, themeRows } from "@/lib/library/rows";
import { STARTERS } from "@/lib/library/starters";
import type { LibraryEntry } from "@/lib/library/store";
import type { Reading } from "@/lib/reading/progress";
import { AboutScore } from "./about-score";
import { FilterBar } from "./filter-bar";
import { NowStrip } from "./now-strip";
import { type CardActions, PieceCard } from "./piece-card";
import { GRID, PieceRow } from "./piece-row";
import { PreviewDialog } from "./preview-dialog";
import { QuickChoices, Sidebar } from "./sidebar";
import { useCatalogue } from "./use-catalogue";
import { useFavourites } from "./use-favourites";
import { useFilters } from "./use-filters";
import { useShowWhen } from "./use-first-view";
import { useOpenItem } from "./use-open";

/** What the pieces that were found have in common. */
function titleOf({ level, kind, composer, row, favourites, source, text }: Filters): string {
  const parts = [
    favourites && "Favourites",
    source === "own" && SOURCE_NAMES.own,
    row && rowTitle(row),
    level && LEVEL_NAMES[level - 1],
    kind && KINDS.find(({ id }) => id === kind)?.name,
    composer,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : text.trim() ? "Found" : "All pieces";
}

/** The whole home page: what is under way, and rows of what there is to start on, or what was found. */
export function Shelf({
  entries,
  account,
  start,
  favourites: given,
  reading,
  ready,
  loading,
  actions: buttons,
  notices,
}: {
  entries: LibraryEntry[];
  account: Account | null;
  /** What came with the page, see lib/library/first-view.ts. */
  start: ListStart | null;
  favourites: string[] | null;
  reading: Reading | null;
  /** `entries` are the ones this person has, not just none yet. */
  ready: boolean;
  /** Nothing to show yet, on the way back from a lesson. */
  loading: boolean;
  /** Buttons for the top of the page. */
  actions: ReactNode;
  /** What has to be said before anything else. */
  notices: ReactNode;
}) {
  const { catalogue, complete, failed, reload } = useCatalogue(start);
  const { opening, open } = useOpenItem();
  const { filters, restored, change } = useFilters();
  const { favourites, setFavourite } = useFavourites(given);
  const [shown, setShown] = useState<{ window: "about" | "preview"; key: string } | null>(null);

  const items = useMemo(
    () => browseItems(entries, STARTERS, catalogue, favourites),
    [entries, catalogue, favourites],
  );
  const counts = useMemo(
    () =>
      complete || !start
        ? countItems(items)
        : addCounts([start.counts, countItems(items.filter(isExtra))]),
    [items, complete, start],
  );
  const rows = useMemo(
    () => [...ownRows(items, favourites), ...themeRows(items, counts)],
    [items, favourites, counts],
  );
  const inProgress = useMemo(() => items.filter(underWay), [items]);
  const marked = useMemo(() => items.filter((item) => item.favourite).length, [items]);

  // Typing stays smooth while thousands of pieces are looked through.
  const settled = useDeferredValue(filters);
  /** Rows are for looking around. Whoever wants something in particular gets all there is of it. */
  const looking = isFiltered(settled) || settled.sort !== NO_FILTERS.sort;
  const found = useMemo(() => browse(items, settled), [items, settled]);
  const finished = found.filter(({ entry }) => entry && entry.progress >= 1).length;

  const all = complete || failed;
  const everything = useMemo(() => menuChoices(items, NO_FILTERS), [items]);
  const menu = useMemo(() => menuChoices(items, settled), [items, settled]);
  const side = useMemo<SideChoices>(
    () =>
      // Before all pieces are here, only the numbers without a filter are known.
      isFiltered(settled) && all
        ? sideChoices(items, settled)
        : { ...counts, favourites: complete ? marked : Math.max(marked, favourites.size) },
    [items, settled, all, counts, complete, marked, favourites],
  );
  // What came with the page has all favourites of someone signed in, but not those of a guest.
  const usual = !looking && (given !== null || marked >= favourites.size);
  useShowWhen(ready && restored && settled === filters && (usual || all));

  const choose = (part: Partial<Filters>) => {
    change({ ...filters, ...part }, filters, true);
    // The button that was used can be gone now, so give keyboard users a place to carry on from.
    if (!looking) document.getElementById("library")?.focus({ preventScroll: true });
    scrollTo({ top: 0, behavior: "instant" });
  };
  const clear = () => choose(NO_FILTERS);

  const toggleFavourite = (item: BrowseItem, button?: HTMLElement) => {
    const before = button?.getBoundingClientRect().top;
    // oxlint-disable-next-line react-dom/no-flush-sync
    flushSync(() => {
      setFavourite(favouriteKey(item), !item.favourite);
      const old = item.catalogue && oldFile(item.catalogue);
      if (item.favourite && old && favourites.has(old)) setFavourite(old, false);
    });
    // The first favourite puts a row above this one. What was clicked stays under the pointer.
    if (before !== undefined && button!.isConnected)
      scrollBy({ top: button!.getBoundingClientRect().top - before, behavior: "instant" });
  };
  const inWindow = (window: "about" | "preview") =>
    shown?.window === window ? (items.find(({ key }) => key === shown.key) ?? null) : null;
  const windowActions = {
    onClose: () => setShown(null),
    onFavourite: (item: BrowseItem) => toggleFavourite(item),
    onOpen: (item: BrowseItem) => {
      setShown(null);
      void open(item);
    },
  };
  const actions: CardActions = {
    account,
    sort: settled.sort,
    opening,
    onOpen: (item) => void open(item),
    onAbout: (item) => setShown({ window: "about", key: item.key }),
    onPreview: (item) => {
      // Browsers only let sound start from a click, and this is the click.
      void appAudio().unlock();
      setShown({ window: "preview", key: item.key });
    },
    onFavourite: toggleFavourite,
  };
  const choices = {
    filters,
    counts,
    side,
    onChoose: choose,
    onClear: clear,
  };

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
      <div className="sticky top-0 h-dvh overflow-y-auto border-r border-raised [scrollbar-width:thin] max-lg:hidden">
        <p className="flex h-17 items-center px-5.5 text-lg font-semibold tracking-tight">
          Piano Lessons
        </p>
        {!loading && <Sidebar {...choices} />}
      </div>
      <div className="min-w-0 px-4 pb-24 sm:px-7">
        <header className="flex flex-wrap items-center gap-x-2 gap-y-2 py-3 max-sm:gap-x-1.5 lg:h-17 lg:py-0">
          <h1 className="mr-auto text-lg font-semibold tracking-tight whitespace-nowrap lg:sr-only">
            Piano Lessons
          </h1>
          <FilterBar
            filters={filters}
            menu={menu}
            everything={everything}
            onChoose={choose}
            onSearch={(text) => change({ ...filters, text }, filters, false)}
          />
          {buttons}
        </header>
        {!loading && (
          <main id="library" tabIndex={-1} className="flex flex-col gap-6 outline-none!">
            {notices}
            {failed && (
              <p role="alert" className="flex flex-wrap items-center gap-3 text-soft">
                The catalogue could not be loaded.
                <Button onClick={reload}>Try again</Button>
              </p>
            )}
            {!looking && (
              <>
                <NowStrip items={inProgress} reading={reading} actions={actions} />
                <QuickChoices {...choices} />
                {rows.map((row) => (
                  <PieceRow key={row.id} row={row} actions={actions} onSeeAll={choose} />
                ))}
              </>
            )}
            <section id="pieces" aria-labelledby="pieces-title" className="@container">
              <header className="mb-3 flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1">
                <h2 id="pieces-title" className="text-xl font-semibold tracking-tight">
                  {titleOf(settled)}
                </h2>
                <p role="status" className="text-sm text-soft tabular-nums">
                  {looking && !all
                    ? "Looking…"
                    : `${(looking ? found.length : counts.total).toLocaleString("en")} ${(looking ? found.length : counts.total) === 1 ? "piece" : "pieces"}`}
                </p>
                {looking && finished > 0 && (
                  <p className="text-sm text-soft tabular-nums">{finished} finished</p>
                )}
                {looking && (
                  <Button variant="quiet" icon="close" onClick={clear} className="ml-auto">
                    Clear
                  </Button>
                )}
              </header>
              {found.length ? (
                // A new search starts at the top again.
                <LongList
                  key={JSON.stringify(settled)}
                  items={found}
                  actions={actions}
                  first={looking ? PAGE : 0}
                />
              ) : (
                all && (
                  <p className="py-10 text-center text-soft">
                    {settled.favourites && !marked
                      ? "No favourites yet. Choose the heart on a piece to keep it here."
                      : "Nothing found. Try fewer filters or another spelling."}
                  </p>
                )
              )}
            </section>
          </main>
        )}
      </div>
      <AboutScore item={inWindow("about")} account={account} {...windowActions} />
      <PreviewDialog item={inWindow("preview")} {...windowActions} />
    </div>
  );
}

const PAGE = 60;

/** Shows more cards as the end comes near: thousands at once would make the page slow. */
function LongList({
  items,
  actions,
  first,
}: {
  items: BrowseItem[];
  actions: CardActions;
  /** How many to begin with. None below the rows, until somebody gets there. */
  first: number;
}) {
  const [shown, setShown] = useState(first);
  const end = useRef<HTMLDivElement>(null);
  const more = shown < items.length;
  useEffect(() => {
    if (!more) return;
    const observer = new IntersectionObserver(
      ([entry]) => entry.isIntersecting && setShown((count) => count + PAGE),
      { rootMargin: "800px" },
    );
    observer.observe(end.current!);
    return () => observer.disconnect();
    // Watched anew after each page: when the end is still in sight, nothing else would report it.
  }, [more, shown]);
  return (
    <>
      <ul className={GRID}>
        {items.slice(0, shown).map((item) => (
          <PieceCard key={item.key} item={item} actions={actions} />
        ))}
      </ul>
      {more && <div ref={end} />}
    </>
  );
}

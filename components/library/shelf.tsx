"use client";

import Link from "next/link";
import {
  type ReactNode,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button, IconButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import type { Account } from "@/lib/account/types";
import { appAudio } from "@/lib/audio/app-audio";
import { type Level, LEVEL_NAMES } from "@/lib/lesson/level";
import {
  browse,
  type BrowseItem,
  browseItems,
  favouriteKey,
  type Filters,
  isFiltered,
  NO_FILTERS,
  SOURCE_NAMES,
  type Sort,
  underWay,
} from "@/lib/library/browse";
import { type MuseScorePiece, oldFile } from "@/lib/library/catalogue";
import { type ListStart, SAVED_FILTERS } from "@/lib/library/first-view";
import { STARTERS } from "@/lib/library/starters";
import type { LibraryEntry } from "@/lib/library/store";
import { AboutScore } from "./about-score";
import { FavouriteButton } from "./favourite-button";
import { FilterBar } from "./filter-bar";
import { clock, compact, percent, shortName, splitTitle } from "./format";
import { canChange, PieceMenu } from "./piece-menu";
import { PreviewDialog } from "./preview-dialog";
import { useCatalogue } from "./use-catalogue";
import { useCover } from "./use-cover";
import { useCameWithPage, useShowWhen } from "./use-first-view";
import { useFavourites } from "./use-favourites";
import { useOpenItem } from "./use-open";

const GRID =
  "grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-4 sm:grid-cols-[repeat(auto-fill,minmax(11.5rem,1fr))] sm:gap-5";

function savedFilters(): Filters {
  try {
    return { ...NO_FILTERS, ...JSON.parse(sessionStorage.getItem(SAVED_FILTERS) ?? "{}") };
  } catch {
    return NO_FILTERS;
  }
}

/** Lessons under way and everything there is to start on, to look through and pick from. */
export function Shelf({
  entries,
  account,
  start,
  favourites: given,
  ready,
}: {
  entries: LibraryEntry[];
  account: Account | null;
  /** What came with the page, see lib/library/first-view.ts. */
  start: ListStart | null;
  favourites: string[] | null;
  /** `entries` are the ones this person has, not just none yet. */
  ready: boolean;
}) {
  const { catalogue, genres, missing, complete, failed, reload } = useCatalogue(start);
  const { opening, open } = useOpenItem();
  // The server does not know a search from before a reload, so the first render has none either.
  const cameWithPage = useCameWithPage();
  const [filters, setFilters] = useState(() => (cameWithPage ? NO_FILTERS : savedFilters()));
  const [restored, setRestored] = useState(!cameWithPage);
  useLayoutEffect(() => {
    if (restored) return;
    setFilters(savedFilters());
    setRestored(true);
  }, [restored]);
  const { favourites, setFavourite } = useFavourites(given);
  const [shown, setShown] = useState<{ window: "about" | "preview"; key: string } | null>(null);

  const change = (next: Filters) => {
    setFilters(next);
    try {
      sessionStorage.setItem(SAVED_FILTERS, JSON.stringify(next));
    } catch {
      // Without storage the filters last until the next lesson.
    }
  };

  const items = useMemo(
    () => browseItems(entries, STARTERS, catalogue, favourites),
    [entries, catalogue, favourites],
  );
  // Typing stays smooth while thousands of pieces are looked through.
  const settled = useDeferredValue(filters);
  const searching = isFiltered(settled);
  const inProgress = useMemo(() => items.filter(underWay), [items]);
  const found = useMemo(
    () => browse(searching ? items : items.filter((item) => !underWay(item)), settled),
    [items, searching, settled],
  );

  // Anything but the usual list needs all of it.
  const usual = !searching && settled.sort === NO_FILTERS.sort;
  useShowWhen(ready && restored && settled === filters && (usual || complete || failed));
  const count = found.length + (searching ? 0 : missing);

  const toggleFavourite = (item: BrowseItem) => {
    setFavourite(favouriteKey(item), !item.favourite);
    const old = item.catalogue && oldFile(item.catalogue);
    if (item.favourite && old && favourites.has(old)) setFavourite(old, false);
  };
  const inWindow = (window: "about" | "preview") =>
    shown?.window === window ? (items.find(({ key }) => key === shown.key) ?? null) : null;
  const windowActions = {
    onClose: () => setShown(null),
    onFavourite: toggleFavourite,
    onOpen: (item: BrowseItem) => {
      setShown(null);
      void open(item);
    },
  };

  const card = (item: BrowseItem) => (
    <ItemCard
      key={item.key}
      item={item}
      account={account}
      sort={settled.sort}
      opening={opening === item.key}
      onOpen={() => void open(item)}
      onAbout={() => setShown({ window: "about", key: item.key })}
      onPreview={() => {
        // Browsers only let sound start from a click, and this is the click.
        void appAudio().unlock();
        setShown({ window: "preview", key: item.key });
      }}
      onFavourite={() => toggleFavourite(item)}
    />
  );
  return (
    <>
      {inProgress.length > 0 && !searching && (
        <Section id="in-progress" title="In progress">
          <ul className={GRID}>{inProgress.map(card)}</ul>
        </Section>
      )}
      <Section
        id="choose"
        title="Choose a piece"
        note={
          searching && !complete && !failed
            ? "Looking…"
            : `${count.toLocaleString("en")} ${count === 1 ? "piece" : "pieces"}`
        }
      >
        <FilterBar filters={filters} genres={genres} onChange={change} />
        {failed && (
          <p role="alert" className="mb-5 flex flex-wrap items-center gap-3 text-soft">
            The catalogue could not be loaded.
            <Button onClick={reload}>Try again</Button>
          </p>
        )}
        {found.length ? (
          // A new search starts at the top again.
          <LongList key={JSON.stringify(settled)} items={found} card={card} />
        ) : (
          (complete || failed) && (
            <p className="py-10 text-center text-soft">
              {settled.favourites && !items.some((item) => item.favourite)
                ? "No favourites yet. Choose the heart on a piece to keep it here."
                : "Nothing found. Try fewer filters or another spelling."}
            </p>
          )
        )}
      </Section>
      <AboutScore item={inWindow("about")} account={account} {...windowActions} />
      <PreviewDialog item={inWindow("preview")} {...windowActions} />
    </>
  );
}

const PAGE = 60;

/** Shows more cards as the end comes near: thousands at once would make the page slow. */
function LongList({ items, card }: { items: BrowseItem[]; card: (item: BrowseItem) => ReactNode }) {
  const [shown, setShown] = useState(PAGE);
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
      <ul className={GRID}>{items.slice(0, shown).map(card)}</ul>
      {more && <div ref={end} />}
    </>
  );
}

function Section({
  id,
  title,
  note,
  children,
}: {
  id: string;
  title: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id}>
      <div className="mb-4 flex items-baseline gap-3">
        <h2 id={id} className="text-xl font-semibold tracking-tight">
          {title}
        </h2>
        {note && (
          <p role="status" className="text-sm text-soft tabular-nums">
            {note}
          </p>
        )}
      </div>
      {children}
    </section>
  );
}

const SURFACE = "group relative rounded-card bg-panel p-1.5 hover:bg-raised";
const PICTURE = "relative aspect-[5/2] overflow-hidden rounded-[9px]";

/** Buttons on the picture. On a screen without a mouse there is nothing to hover, so they stay. */
const ON_HOVER =
  "opacity-0 group-hover:opacity-100 group-has-focus-visible:opacity-100 group-has-aria-expanded:opacity-100 pointer-coarse:opacity-100";
const ON_PICTURE = `bg-panel! text-ink! hover:bg-raised! ${ON_HOVER}`;

/** Covers the whole card, so the picture and the text are one target. */
const TARGET =
  "max-w-full truncate align-top outline-none! after:absolute after:inset-0 after:rounded-card focus-visible:after:outline-2 focus-visible:after:outline-offset-3 focus-visible:after:outline-ink";

/** The first line of the music, and under it what it is. */
function Card({
  cover,
  source,
  byline,
  level,
  popularity,
  progress,
  menu,
  children,
}: {
  cover: string | null;
  /** Where it is from, in the corner of the picture. */
  source?: string;
  byline: string;
  level?: Level;
  /** On MuseScore, in the terms the list is ordered by. */
  popularity?: ReactNode;
  /** 0 to 1. Once a lesson is under way, how far it is matters more than how hard it is. */
  progress?: number;
  menu?: ReactNode;
  /** The name, as the link or button that opens the piece. */
  children: ReactNode;
}) {
  return (
    <li className={SURFACE}>
      <div className={`${PICTURE} bg-paper p-1.5`}>
        {cover && (
          // Decoded with the card: no blank paper on the way back from a lesson.
          <img
            src={cover}
            alt=""
            width={360}
            height={144}
            decoding="sync"
            loading="lazy"
            // After the code that makes the buttons work.
            fetchPriority="low"
            className="size-full object-contain"
          />
        )}
        {source && (
          <span className="pointer-events-none absolute bottom-1 left-1 max-w-[calc(100%-8px)] truncate rounded-md bg-panel px-1.5 py-0.5 text-xs text-ink">
            {source}
          </span>
        )}
      </div>
      <div className="px-1.5 pt-2.5 pb-1">
        <h3 className="truncate text-[15px] leading-tight font-medium">{children}</h3>
        <div className="mt-1 flex items-center gap-2 text-[13px] leading-tight">
          <p className="min-w-0 flex-1 truncate text-soft" aria-live="polite">
            {byline}
          </p>
          {progress === undefined ? (
            <>
              {popularity}
              {level && <Difficulty level={level} />}
            </>
          ) : (
            <span className="tabular-nums">{percent(progress)}</span>
          )}
        </div>
      </div>
      {menu && <div className="absolute top-2.5 right-2.5 flex gap-1">{menu}</div>}
    </li>
  );
}

function ItemCard({
  item,
  account,
  sort,
  opening,
  onOpen,
  onAbout,
  onPreview,
  onFavourite,
}: {
  item: BrowseItem;
  account: Account | null;
  sort: Sort;
  opening: boolean;
  onOpen: () => void;
  onAbout: () => void;
  onPreview: () => void;
  onFavourite: () => void;
}) {
  const { entry, catalogue, seconds } = item;
  const cover = useCover(item);
  const byline = [seconds && clock(seconds), shortName(item.composer)].filter(Boolean).join(" · ");
  // Titles from the catalogue were tidied, and what follows a dash there tells pieces apart.
  const name = catalogue ? item.title : splitTitle(item.title)[0];
  return (
    <Card
      cover={cover}
      source={SOURCE_NAMES[item.source]}
      byline={opening ? "Opening…" : byline}
      level={item.level}
      popularity={catalogue?.source === "pdmx" && <Popularity of={catalogue} sort={sort} />}
      progress={underWay(item) ? entry!.progress : undefined}
      menu={
        <>
          <IconButton
            icon="play"
            label={`Preview ${name}`}
            size="small"
            onClick={onPreview}
            className={ON_PICTURE}
          />
          {entry || canChange(item, account) ? (
            <PieceMenu
              item={item}
              account={account}
              onAbout={catalogue && onAbout}
              className={ON_HOVER}
            />
          ) : (
            catalogue && (
              <IconButton
                icon="info"
                label={`About ${name}`}
                size="small"
                onClick={onAbout}
                className={ON_PICTURE}
              />
            )
          )}
          {/* In the corner, where it stays once it is set. A small screen has room for two, and the
              preview has it too. */}
          <FavouriteButton
            item={item}
            size="small"
            onToggle={onFavourite}
            className={item.favourite ? "" : `${ON_HOVER} pointer-coarse:hidden`}
          />
        </>
      }
    >
      {entry ? (
        <Link href={`/practice/${entry.id}`} title={item.title} className={TARGET}>
          {name}
        </Link>
      ) : (
        <button
          type="button"
          aria-busy={opening}
          title={item.title}
          onClick={onOpen}
          className={TARGET}
        >
          {name}
        </button>
      )}
    </Card>
  );
}

/** Favourites, unless the list is ordered by something else people on MuseScore did. */
function Popularity({ of, sort }: { of: MuseScorePiece; sort: Sort }) {
  const [icon, label, value] =
    sort === "views"
      ? (["eye", "Views", compact(of.views)] as const)
      : sort === "rating"
        ? (["star", "Rating", of.ratings ? of.rating.toFixed(1) : "–"] as const)
        : (["people", "Favourites", compact(of.favourites)] as const);
  return (
    <span
      title={`${label} on MuseScore`}
      className="relative z-10 flex items-center gap-1 text-soft tabular-nums"
    >
      <Icon name={icon} size={13} />
      <span className="sr-only">{label}: </span>
      {value}
    </span>
  );
}

/** Rising bars, like signal strength: more of them lit is harder. */
function Difficulty({ level }: { level: Level }) {
  const name = `Difficulty ${level} of 4: ${LEVEL_NAMES[level - 1]}`;
  return (
    // Above the link that covers the card, so the pointer can ask what it means.
    <span
      role="img"
      aria-label={name}
      title={name}
      className="relative z-10 flex items-end gap-[2px]"
    >
      {LEVEL_NAMES.map((label, i) => (
        <span
          key={label}
          className={`w-[3px] rounded-[1px] ${i < level ? "bg-ink" : "bg-white/25"}`}
          style={{ height: 4 + i * 2.5 }}
        />
      ))}
    </span>
  );
}

"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "@/components/ui/icon";
import type { Account } from "@/lib/account/types";
import { groundOf } from "@/lib/cover/draw";
import { type BrowseItem, type Sort, SOURCE_NAMES, underWay } from "@/lib/library/browse";
import type { MuseScorePiece } from "@/lib/library/catalogue";
import { LEVEL_NAMES } from "@/lib/lesson/level";
import { LevelBars } from "./difficulty";
import { FavouriteButton } from "./favourite-button";
import { clock, compact, percent, shortName, shortTitle } from "./format";
import { PieceMenu } from "./piece-menu";
import { useCover } from "./use-cover";

/** Covers the whole card, so the picture and the text are one target. */
export const TARGET =
  "outline-none! after:absolute after:inset-0 after:rounded-card focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-ink";

export function Cover({ item, className }: { item: BrowseItem; className: string }) {
  const cover = useCover(item);
  return (
    <div
      className={`overflow-hidden ${className}`}
      style={{ backgroundColor: groundOf(item.catalogue?.composer ?? item.composer) }}
    >
      {cover && (
        // Decoded with the card: nothing flashes on the way back from a lesson.
        <img
          src={cover}
          alt=""
          width={240}
          height={180}
          decoding="sync"
          loading="lazy"
          // After the code that makes the buttons work.
          fetchPriority="low"
          className="size-full object-cover"
        />
      )}
    </div>
  );
}

export interface CardActions {
  account: Account | null;
  sort: Sort;
  /** The key of the piece that is being opened. */
  opening: string | null;
  onOpen: (item: BrowseItem) => void;
  onAbout: (item: BrowseItem) => void;
  onPreview: (item: BrowseItem) => void;
  onFavourite: (item: BrowseItem, button: HTMLElement) => void;
}

export function PieceCard({ item, actions }: { item: BrowseItem; actions: CardActions }) {
  const { entry, catalogue, seconds, level } = item;
  const { account, sort, onOpen, onAbout, onPreview, onFavourite } = actions;
  const opening = actions.opening === item.key;
  const name = shortTitle(item.title);
  const byline = [seconds && clock(seconds), shortName(item.composer)].filter(Boolean).join(" · ");
  return (
    <li className="group relative min-w-0">
      <Cover
        item={item}
        className="aspect-4/3 rounded-xl transition-[filter] group-hover:brightness-110"
      />
      <p className="pointer-events-none absolute top-2 left-2 max-w-[calc(100%-1rem)] truncate rounded-md bg-room px-1.5 py-0.5 text-xs text-ink">
        <span className="sr-only">From: </span>
        {SOURCE_NAMES[item.source]}
      </p>
      <h3
        title={item.title}
        className="mt-2 text-[15px] leading-tight font-semibold text-pretty break-words"
      >
        {entry ? (
          <Link href={`/practice/${entry.id}`} className={`line-clamp-2 ${TARGET}`}>
            {name}
          </Link>
        ) : (
          <button
            type="button"
            aria-busy={opening}
            onClick={() => onOpen(item)}
            className={`line-clamp-2 w-full text-start ${TARGET}`}
          >
            {name}
          </button>
        )}
      </h3>
      <p className="mt-0.5 truncate text-[13.5px] text-soft tabular-nums" aria-live="polite">
        {opening ? "Opening…" : byline}
      </p>
      <div className="flex h-7 items-center gap-1 text-[13px] text-soft max-sm:text-[12.5px] pointer-coarse:h-9">
        {level && (
          <span className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            <LevelBars level={level} />
            <span className="truncate">{LEVEL_NAMES[level - 1]}</span>
          </span>
        )}
        {catalogue?.source === "pdmx" && <Votes of={catalogue} sort={sort} />}
        {catalogue && !catalogue.public && account?.admin && (
          <span title="Only you can see this" className="relative z-10">
            <Icon name="lock" size={14} />
            <span className="sr-only">Only you can see this</span>
          </span>
        )}
        <span className="relative z-10 -mr-1.5 ml-auto flex">
          <FavouriteButton
            item={item}
            size="small"
            className="max-sm:pointer-coarse:w-7"
            onToggle={(button) => onFavourite(item, button)}
          />
          <PieceMenu
            item={item}
            account={account}
            onAbout={catalogue && (() => onAbout(item))}
            className="max-sm:pointer-coarse:w-7"
          />
        </span>
      </div>
      {/* On the picture, but after the name for anyone who goes through the page by keyboard. */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex aspect-4/3 items-end justify-between gap-1 p-2">
        <Progress item={item} />
        <button
          type="button"
          aria-label={`Preview ${name}`}
          title="Listen"
          onClick={() => onPreview(item)}
          className="pointer-events-auto relative z-10 ml-auto grid size-8 shrink-0 place-items-center rounded-full bg-room pl-0.5 text-ink hover:bg-raised pointer-coarse:size-9"
        >
          <Icon name="play" size={15} />
        </button>
      </div>
    </li>
  );
}

function Progress({ item }: { item: BrowseItem }): ReactNode {
  const { entry } = item;
  const look =
    "flex h-7.5 items-center gap-1.5 rounded-full bg-room px-2.5 text-[13px] font-semibold";
  if (entry && underWay(item))
    return (
      <span className={look}>
        <Share value={entry.progress} className="w-8" />
        <span className="sr-only">Done: </span>
        {percent(entry.progress)}
      </span>
    );
  if (entry && entry.progress >= 1)
    return (
      <span className={look}>
        <Icon name="check" size={15} className="-ml-0.5 text-good" />
        Finished
      </span>
    );
  return null;
}

/** The number is always written beside it. */
export const Share = ({ value, className }: { value: number; className: string }) => (
  <span aria-hidden="true" className={`h-1.25 overflow-hidden rounded-full bg-line ${className}`}>
    <span className="block h-full rounded-full bg-ink" style={{ width: percent(value) }} />
  </span>
);

/** Only when the list is ordered by it. */
function Votes({ of, sort }: { of: MuseScorePiece; sort: Sort }) {
  if (sort !== "views" && sort !== "rating") return null;
  const [icon, label, value] =
    sort === "views"
      ? (["eye", "Views", compact(of.views)] as const)
      : (["star", "Rating", of.ratings ? of.rating.toFixed(1) : "–"] as const);
  return (
    <span
      title={`${label} on MuseScore`}
      className="relative z-10 flex items-center gap-1 tabular-nums"
    >
      <Icon name={icon} size={13} />
      <span className="sr-only">{label}: </span>
      {value}
    </span>
  );
}

"use client";

import Link from "next/link";
import type { BrowseItem } from "@/lib/library/browse";
import type { Reading } from "@/lib/reading/progress";
import { percent, shortTitle } from "./format";
import { type CardActions, Cover, Share, TARGET } from "./piece-card";
import { PieceMenu } from "./piece-menu";
import { ReadingTile } from "./reading-tile";
import { ScrollButtons, ScrollList, useScroller } from "./scroller";
import { LOOKS_LIKE_BUTTON, TILE } from "./tile";

/** What to do next: carry on with a lesson, the last one first, or learn to read. */
export function NowStrip({
  items,
  reading,
  actions,
}: {
  items: BrowseItem[];
  reading: Reading | null;
  actions: CardActions;
}) {
  if (!items.length) return <ReadingTile given={reading} wide />;
  return (
    <div
      className={`grid items-end gap-x-4 gap-y-3 ${items.length > 1 ? "lg:grid-cols-[2fr_1fr]" : "lg:grid-cols-[1fr_2fr]"}`}
    >
      <Lessons items={items} actions={actions} />
      <ReadingTile given={reading} />
    </div>
  );
}

function Lessons({ items, actions }: { items: BrowseItem[]; actions: CardActions }) {
  const scroller = useScroller();
  const latest = items.toSorted(
    (a, b) => (b.entry!.lastPractisedAt ?? 0) - (a.entry!.lastPractisedAt ?? 0),
  );
  // Two fit beside each other. The heading is only needed for the buttons that show the others.
  const many = items.length > 2;
  return (
    <section aria-labelledby="in-progress" className="min-w-0">
      <header className={many ? "mb-2.5 flex min-h-8 items-center justify-between" : "sr-only"}>
        <h2 id="in-progress" className="text-xl font-semibold tracking-tight">
          In progress
        </h2>
        {many && <ScrollButtons of={scroller} name="In progress" />}
      </header>
      <ScrollList
        of={scroller}
        className={`auto-cols-[min(21rem,92%)] gap-3 lg:gap-4 ${items.length > 1 ? "lg:auto-cols-[calc((100%-1rem)/2)]" : "lg:auto-cols-[100%]"}`}
      >
        {latest.map((item, i) => (
          <LessonTile key={item.key} item={item} first={i === 0} actions={actions} />
        ))}
      </ScrollList>
    </section>
  );
}

function LessonTile({
  item,
  first,
  actions,
}: {
  item: BrowseItem;
  first: boolean;
  actions: CardActions;
}) {
  const entry = item.entry!;
  return (
    <li className={`${TILE} pr-1.5!`}>
      <Cover item={item} className="h-13.5 w-17 shrink-0 rounded-lg" />
      <div className="min-w-0 flex-1">
        <h3 title={item.title} className="truncate text-[15.5px] font-semibold">
          <Link href={`/practice/${entry.id}`} className={TARGET}>
            {shortTitle(item.title)}
          </Link>
        </h3>
        <p className="mt-0.5 flex items-center gap-2 text-[13px] text-soft tabular-nums">
          <Share value={entry.progress} className="max-w-28 flex-1" />
          {percent(entry.progress)}
        </p>
      </div>
      <span
        aria-hidden="true"
        className={`${LOOKS_LIKE_BUTTON} ${first ? "bg-ink text-room" : "bg-raised"}`}
      >
        Carry on
      </span>
      <span className="relative z-10 -ml-2 flex">
        <PieceMenu
          item={item}
          account={actions.account}
          onAbout={item.catalogue && (() => actions.onAbout(item))}
        />
      </span>
    </li>
  );
}

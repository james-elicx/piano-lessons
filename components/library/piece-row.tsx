"use client";

import { Icon } from "@/components/ui/icon";
import type { BrowseItem, Filters } from "@/lib/library/browse";
import type { Row } from "@/lib/library/rows";
import { type CardActions, PieceCard } from "./piece-card";
import { ScrollButtons, ScrollList, useScroller } from "./scroller";

/** As many cards side by side as the room allows. On a phone the next one looks in. */
const WIDTHS =
  "auto-cols-[9.75rem] gap-3 @xl:auto-cols-[calc((100%-3rem)/4)] @xl:gap-4 @3xl:auto-cols-[calc((100%-4rem)/5)] @5xl:auto-cols-[calc((100%-5rem)/6)] @7xl:auto-cols-[calc((100%-6rem)/7)] @[100rem]:auto-cols-[calc((100%-7rem)/8)]";
/** The same widths for all that was found. */
export const GRID =
  "grid grid-cols-2 gap-x-3 gap-y-5 @xl:grid-cols-4 @xl:gap-x-4 @3xl:grid-cols-5 @5xl:grid-cols-6 @7xl:grid-cols-7 @[100rem]:grid-cols-8";

export function PieceRow({
  row,
  actions,
  onSeeAll,
}: {
  row: Row;
  actions: CardActions;
  onSeeAll: (filters: Partial<Filters>) => void;
}) {
  const { id, title, items, total, filters } = row;
  const scroller = useScroller();
  return (
    <section aria-labelledby={`row-${id}`} className="@container">
      <header className="mb-2.5 flex min-h-8 items-center gap-2">
        <h2 id={`row-${id}`} className="mr-auto text-xl font-semibold tracking-tight">
          {title}
        </h2>
        {total > items.length && (
          <button
            type="button"
            aria-label={`See all ${total.toLocaleString("en")} in ${title}`}
            onClick={() => onSeeAll(filters)}
            className="flex h-8 items-center gap-0.5 rounded-control pl-2 text-sm whitespace-nowrap text-soft tabular-nums hover:text-ink pointer-coarse:h-11"
          >
            See all {total.toLocaleString("en")}
            <Icon name="chevron-right" size={16} />
          </button>
        )}
        <ScrollButtons of={scroller} name={title} />
      </header>
      <ScrollList of={scroller} className={WIDTHS}>
        {items.map((item: BrowseItem) => (
          <PieceCard key={item.key} item={item} actions={actions} />
        ))}
      </ScrollList>
    </section>
  );
}

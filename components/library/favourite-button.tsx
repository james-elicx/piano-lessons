"use client";

import { IconButton } from "@/components/ui/button";
import type { BrowseItem } from "@/lib/library/browse";

/** Filled once it is one of the learner's favourites. */
export function FavouriteButton({
  item,
  size,
  className = "",
  onToggle,
}: {
  item: BrowseItem;
  size?: "small";
  className?: string;
  onToggle: (button: HTMLElement) => void;
}) {
  return (
    <IconButton
      icon="heart"
      label={item.favourite ? "Remove from favourites" : "Add to favourites"}
      aria-pressed={item.favourite}
      size={size}
      onClick={(event) => onToggle(event.currentTarget)}
      className={`aria-pressed:border-transparent! aria-pressed:bg-transparent! aria-pressed:text-ink! aria-pressed:hover:bg-raised! aria-pressed:[&_svg]:fill-current ${className}`}
    />
  );
}

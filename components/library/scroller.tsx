"use client";

import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { IconButton } from "@/components/ui/button";

/** Which way there is more to see. Until the browser has measured, there is more on the right. */
interface Room {
  left: boolean;
  right: boolean;
}

/** For a row that scrolls sideways: by hand, with a wheel, with the keyboard, or with two buttons. */
export function useScroller() {
  const list = useRef<HTMLUListElement>(null);
  const [room, setRoom] = useState<Room>({ left: false, right: true });

  const measure = useCallback(() => {
    // The browser can still report a last change after the row is gone.
    if (!list.current) return;
    const { scrollLeft, scrollWidth, clientWidth } = list.current;
    const left = scrollLeft > 4;
    const right = scrollLeft + clientWidth < scrollWidth - 4;
    setRoom((now) => (now.left === left && now.right === right ? now : { left, right }));
  }, []);
  useEffect(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(list.current!);
    return () => observer.disconnect();
  }, [measure]);

  /** Nearly a full width, so the last card that was seen stays in sight. */
  const move = (way: 1 | -1) => {
    const { clientWidth, firstElementChild } = list.current!;
    const card = firstElementChild?.clientWidth ?? 0;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    list.current!.scrollBy({
      left: way * Math.max(card, clientWidth - card),
      behavior: still ? "instant" : "smooth",
    });
  };
  return { list, room, measure, move };
}

type Scrolling = ReturnType<typeof useScroller>;

/** A finger scrolls the row itself, so on a touch screen these are left out. */
export function ScrollButtons({ of: { room, move }, name }: { of: Scrolling; name: string }) {
  const none = !room.left && !room.right;
  return (
    <span className={`flex max-sm:hidden pointer-coarse:hidden ${none ? "invisible" : ""}`}>
      <IconButton
        icon="chevron-left"
        label={`Earlier in ${name}`}
        size="small"
        disabled={!room.left}
        onClick={() => move(-1)}
      />
      <IconButton
        icon="chevron-right"
        label={`More in ${name}`}
        size="small"
        disabled={!room.right}
        onClick={() => move(1)}
      />
    </span>
  );
}

/** Reaches the edges of a phone. The padding elsewhere is room for the outline of what has focus. */
export function ScrollList({
  of: { list, measure },
  className,
  children,
}: {
  of: Scrolling;
  className: string;
  children: ReactNode;
}) {
  return (
    <ul
      ref={list}
      onScroll={measure}
      className={`-mx-4 -my-1.5 grid snap-x scroll-px-4 grid-flow-col overflow-x-auto overscroll-x-contain px-4 py-1.5 [scrollbar-width:none] sm:-mx-1.5 sm:scroll-px-1.5 sm:px-1.5 *:snap-start ${className}`}
    >
      {children}
    </ul>
  );
}

"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { anchorName, anchorTo } from "./anchor";

const DELAY_MS = 450;

/**
 * A visual hint only, so it is hidden from assistive tech: the control itself must carry its name
 * and `aria-keyshortcuts` (Button does both).
 */
export function Tooltip({
  text,
  shortcut,
  side = "top",
  children,
}: {
  text: string;
  shortcut?: string;
  side?: "top" | "bottom";
  children: ReactNode;
}) {
  const id = useId();
  const tip = useRef<HTMLSpanElement>(null);
  const timer = useRef(0);

  const hide = () => {
    clearTimeout(timer.current);
    if (tip.current?.matches(":popover-open")) tip.current.hidePopover();
  };
  const show = (delay: number) => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if (tip.current && !tip.current.matches(":popover-open")) tip.current.showPopover();
    }, delay);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <span
      className="inline-flex"
      style={anchorName(id)}
      onPointerEnter={(event) => event.pointerType === "mouse" && show(DELAY_MS)}
      onPointerLeave={hide}
      onPointerDown={hide}
      onFocus={(event) => event.target.matches(":focus-visible") && show(0)}
      onBlur={hide}
      onKeyDown={hide}
    >
      {children}
      <span
        ref={tip}
        popover="manual"
        aria-hidden="true"
        style={anchorTo(id, side === "top" ? "top" : "bottom")}
        className="pointer-events-none my-2 rounded-lg border border-line bg-raised px-2 py-1 text-[13px] whitespace-nowrap text-ink"
      >
        {text}
        {shortcut && (
          <kbd className="ml-2 rounded border border-line px-1 font-sans text-soft">{shortcut}</kbd>
        )}
      </span>
    </span>
  );
}

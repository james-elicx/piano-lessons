"use client";

import {
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type ReactNode,
} from "react";
import { anchorName, anchorTo } from "./anchor";
import { Icon, type IconName } from "./icon";

/** Spread these on the button that opens it. */
export type TriggerProps = Pick<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "popoverTarget" | "aria-haspopup"
> & { style: CSSProperties };

type Align = "start" | "end" | "center";
const AREA: Record<Align, string> = {
  start: "span-right",
  end: "span-left",
  center: "span-all",
};

const SURFACE =
  "m-0 rounded-card border border-line bg-panel text-sm text-ink shadow-2xl shadow-black/50";

interface FloatingProps {
  trigger: (props: TriggerProps) => ReactNode;
  /** Accessible name. */
  label: string;
  align?: Align;
  side?: "bottom" | "top";
}

/**
 * Native popover: top layer, light dismiss, Escape and focus return come from the browser.
 * `children` may be a function that receives `close`.
 */
export function Popover({
  trigger,
  label,
  align = "start",
  side = "bottom",
  className = "w-72 p-4",
  children,
}: FloatingProps & {
  className?: string;
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  return (
    <>
      {trigger({ popoverTarget: id, "aria-haspopup": "dialog", style: anchorName(id) })}
      <div
        ref={box}
        id={id}
        popover="auto"
        role="dialog"
        aria-label={label}
        style={anchorTo(id, `${side} ${AREA[align]}`)}
        className={`${SURFACE} my-2 max-h-[80dvh] max-w-[calc(100vw-1.5rem)] overflow-auto ${className}`}
      >
        {typeof children === "function" ? children(() => box.current?.hidePopover()) : children}
      </div>
    </>
  );
}

export interface MenuItem {
  label: string;
  icon?: IconName;
  onSelect: () => void;
  disabled?: boolean;
}

/** A short list of actions. Arrow keys, Home and End move; Escape and Tab close. */
export function Menu({
  trigger,
  label,
  align = "end",
  side = "bottom",
  items,
}: FloatingProps & { items: MenuItem[] }) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const buttons = () => [...box.current!.querySelectorAll<HTMLButtonElement>("button:enabled")];

  const move = (event: React.KeyboardEvent) => {
    const all = buttons();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const target = {
      ArrowDown: all[(at + 1) % all.length],
      ArrowUp: all[(at - 1 + all.length) % all.length],
      Home: all[0],
      End: all.at(-1),
    }[event.key];
    if (target) {
      event.preventDefault();
      target.focus();
    } else if (event.key === "Tab") {
      box.current!.hidePopover();
    }
  };

  return (
    <>
      {trigger({ popoverTarget: id, "aria-haspopup": "menu", style: anchorName(id) })}
      <div
        ref={box}
        id={id}
        popover="auto"
        role="menu"
        tabIndex={-1}
        aria-label={label}
        style={anchorTo(id, `${side} ${AREA[align]}`)}
        className={`${SURFACE} my-1 min-w-32 p-1`}
        onKeyDown={move}
        onToggle={(event) => event.newState === "open" && buttons()[0]?.focus()}
      >
        {items.map((item) => (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            tabIndex={-1}
            disabled={item.disabled}
            onClick={() => {
              // Closing first returns focus to the trigger, so an action that moves focus wins.
              box.current!.hidePopover();
              item.onSelect();
            }}
            className="flex h-8 w-full items-center gap-2 rounded-control px-2.5 text-start pointer-coarse:h-11 font-medium hover:bg-raised focus-visible:bg-raised outline-none! disabled:opacity-45"
          >
            {item.icon && <Icon name={item.icon} size={16} className="text-soft" />}
            {item.label}
          </button>
        ))}
      </div>
    </>
  );
}

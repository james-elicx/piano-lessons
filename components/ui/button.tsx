import type { ComponentProps, ReactNode } from "react";
import Link from "next/link";
import { Icon, type IconName } from "./icon";
import { Tooltip } from "./tooltip";

export type ButtonVariant = "primary" | "secondary" | "quiet";
/** `small` is for buttons on top of a card. Both grow on a touch screen, where a finger needs room. */
export type ButtonSize = "small" | "medium";

const BASE =
  "inline-flex shrink-0 items-center justify-center rounded-control font-medium whitespace-nowrap transition-colors select-none disabled:cursor-default disabled:opacity-45 aria-disabled:opacity-45";
const VARIANT: Record<ButtonVariant, string> = {
  primary: "bg-ink text-room not-disabled:hover:bg-white not-disabled:active:bg-soft",
  secondary:
    "border border-line bg-raised text-ink not-disabled:hover:border-faint not-disabled:active:bg-panel",
  quiet: "text-soft not-disabled:hover:bg-raised not-disabled:hover:text-ink",
};
const SIZE: Record<ButtonSize, string> = {
  small: "h-7 gap-1.5 px-2.5 text-[13px] pointer-coarse:h-9",
  medium: "h-9 gap-2 px-3.5 text-sm pointer-coarse:h-11",
};
const SQUARE: Record<ButtonSize, string> = {
  small: "size-7 pointer-coarse:size-9",
  medium: "size-9 pointer-coarse:size-11",
};
const ICON: Record<ButtonSize, number> = { small: 16, medium: 18 };
const PRESSED = "aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-room";

interface Look {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: IconName;
}

const classes = ({ variant = "secondary", size = "medium" }: Look, extra = "") =>
  `${BASE} ${VARIANT[variant]} ${SIZE[size]} ${extra}`;

export type ButtonProps = ComponentProps<"button"> &
  Look & {
    /** Single key, shown in the tooltip and announced. The caller handles the key press. */
    shortcut?: string;
    tooltip?: string;
  };

export function Button({
  variant,
  size,
  icon,
  shortcut,
  tooltip,
  className,
  children,
  ...rest
}: ButtonProps) {
  const button = (
    <button
      type="button"
      aria-keyshortcuts={shortcut}
      {...rest}
      className={classes({ variant, size }, `${PRESSED} ${className ?? ""}`)}
    >
      {icon && <Icon name={icon} size={ICON[size ?? "medium"]} className="-ml-0.5" />}
      {children}
    </button>
  );
  if (!tooltip && !shortcut) return button;
  return (
    <Tooltip text={tooltip ?? "Shortcut"} shortcut={shortcut}>
      {button}
    </Tooltip>
  );
}

/** Icon only. `label` is its accessible name and its tooltip. */
export function IconButton({
  icon,
  label,
  variant = "quiet",
  size = "medium",
  shortcut,
  className = "",
  ...rest
}: Omit<ButtonProps, "children" | "tooltip" | "icon"> & { icon: IconName; label: string }) {
  return (
    <Tooltip text={label} shortcut={shortcut}>
      <button
        type="button"
        aria-label={label}
        aria-keyshortcuts={shortcut}
        {...rest}
        className={`${BASE} ${VARIANT[variant]} ${SQUARE[size]} ${PRESSED} ${className}`}
      >
        <Icon name={icon} size={ICON[size]} />
      </button>
    </Tooltip>
  );
}

/** A link that looks like a button, for going somewhere. */
export function ButtonLink({
  variant,
  size,
  icon,
  className,
  children,
  href,
  ...rest
}: Omit<ComponentProps<"a">, "href"> & Look & { href: string; children: ReactNode }) {
  return (
    <Link href={href} {...rest} className={classes({ variant, size }, className)}>
      {icon && <Icon name={icon} size={ICON[size ?? "medium"]} className="-ml-0.5" />}
      {children}
    </Link>
  );
}

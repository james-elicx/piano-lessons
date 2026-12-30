"use client";

import { useId, type ReactNode } from "react";
import { Icon, type IconName } from "./icon";

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: IconName;
  disabled?: boolean;
}

/** One choice out of a few, all visible. Native radios, so arrow keys work. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  iconOnly = false,
  className = "",
}: {
  /** Accessible name of the group. */
  label: string;
  value: T;
  options: readonly SegmentOption<T>[];
  onChange: (value: T) => void;
  iconOnly?: boolean;
  className?: string;
}) {
  const name = useId();
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={`inline-flex h-9 rounded-control border border-line bg-room p-0.5 text-sm pointer-coarse:h-11 ${className}`}
    >
      {options.map((option) => (
        <label
          key={option.value}
          title={iconOnly ? option.label : undefined}
          className="relative flex min-w-9 flex-auto cursor-pointer items-center justify-center gap-1.5 rounded-[7px] px-2.5 font-medium whitespace-nowrap text-soft transition-colors select-none hover:text-ink has-checked:bg-raised has-checked:text-ink has-checked:shadow-[inset_0_0_0_1px_var(--color-line)] has-focus-visible:outline-2 has-focus-visible:outline-ink has-disabled:cursor-default has-disabled:opacity-45"
        >
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={option.value === value}
            disabled={option.disabled}
            aria-label={iconOnly ? option.label : undefined}
            onChange={() => onChange(option.value)}
            className="absolute inset-0 cursor-[inherit] appearance-none rounded-[7px] outline-none!"
          />
          {option.icon && <Icon name={option.icon} size={18} />}
          {!iconOnly && <span>{option.label}</span>}
        </label>
      ))}
    </div>
  );
}

/** An on/off setting with its label, laid out as one row. */
export function Switch({
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const hintId = useId();
  return (
    <label className="flex min-h-9 cursor-pointer items-center justify-between gap-6 text-sm pointer-coarse:min-h-11 has-disabled:cursor-default has-disabled:opacity-45">
      <span>
        <span className="block font-medium">{label}</span>
        {hint && (
          <span id={hintId} className="block text-[13px] leading-tight text-soft">
            {hint}
          </span>
        )}
      </span>
      <span className="relative h-5.5 w-9.5 shrink-0">
        <input
          type="checkbox"
          role="switch"
          checked={checked}
          disabled={disabled}
          aria-label={label}
          aria-describedby={hint ? hintId : undefined}
          onChange={(event) => onChange(event.target.checked)}
          className="peer absolute inset-0 cursor-[inherit] appearance-none rounded-full border border-faint bg-room transition-colors checked:border-ink checked:bg-ink"
        />
        <span className="pointer-events-none absolute top-[3px] left-[3px] size-4 rounded-full bg-soft transition-transform peer-checked:translate-x-4 peer-checked:bg-room" />
      </span>
    </label>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  format = String,
  hideLabel = false,
  disabled,
  className = "",
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  /** Shown beside the label and read out, for example `(v) => `${v}%``. */
  format?: (value: number) => string;
  hideLabel?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const id = useId();
  const share = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return (
    <div className={`${disabled ? "opacity-45" : ""} ${className}`}>
      <div className={hideLabel ? "sr-only" : "flex items-baseline justify-between gap-4 text-sm"}>
        <label htmlFor={id} className="font-medium">
          {label}
        </label>
        <output htmlFor={id} className="text-soft tabular-nums">
          {format(value)}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={format(value)}
        onChange={(event) => onChange(event.target.valueAsNumber)}
        style={{ "--share": `${share}%` } as React.CSSProperties}
        className={`${TRACK} ${THUMB} block h-8 w-full cursor-pointer pointer-coarse:h-11 appearance-none rounded-full bg-transparent disabled:cursor-default`}
      />
    </div>
  );
}

const TRACK =
  "[&::-webkit-slider-runnable-track]:h-1.5 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-[linear-gradient(to_right,var(--color-ink)_var(--share),var(--color-line)_var(--share))] [&::-moz-range-track]:h-1.5 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-line [&::-moz-range-progress]:h-1.5 [&::-moz-range-progress]:rounded-full [&::-moz-range-progress]:bg-ink";
const THUMB =
  "[&::-webkit-slider-thumb]:-mt-[7px] [&::-webkit-slider-thumb]:size-5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-4 [&::-webkit-slider-thumb]:border-room [&::-webkit-slider-thumb]:bg-ink [&::-moz-range-thumb]:size-3 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-4 [&::-moz-range-thumb]:border-room [&::-moz-range-thumb]:bg-ink";

/** A text field with its label above. */
export function TextField({
  label,
  ...rest
}: { label: ReactNode } & Omit<React.ComponentProps<"input">, "className">) {
  return (
    <label className="block text-sm">
      <span className="mb-1.5 block font-medium">{label}</span>
      <input
        type="text"
        {...rest}
        className="h-9 w-full rounded-control border border-line bg-room px-3 pointer-coarse:h-11 pointer-coarse:text-base placeholder:text-faint hover:border-faint"
      />
    </label>
  );
}

/** One choice out of many, in one line. The browser's own list opens, so it works on a phone too. */
export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  className = "",
}: {
  /** Accessible name. The chosen option should make sense without it. */
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <span className={`relative inline-flex ${className}`}>
      <select
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value as T)}
        className="h-9 w-full min-w-0 appearance-none truncate rounded-control border border-line bg-raised pr-8 pl-3 text-sm font-medium text-ink hover:border-faint pointer-coarse:h-11"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <Icon
        name="chevron-down"
        size={16}
        className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-soft"
      />
    </span>
  );
}

export function SearchField({
  label,
  value,
  onChange,
  className = "",
}: {
  /** Accessible name, also shown while it is empty. */
  label: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <span className={`relative inline-flex ${className}`}>
      <Icon
        name="search"
        size={16}
        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-soft"
      />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-9 w-full min-w-0 rounded-control border border-line bg-room pr-3 pl-9 text-sm placeholder:text-faint hover:border-faint pointer-coarse:h-11 pointer-coarse:text-base"
      />
    </span>
  );
}

import type { ReactNode } from "react";

/* One 24 px grid, one 1.75 stroke. Hands are drawn as the player sees them: thumbs inward. */
const hand = (
  <>
    <path d="M8 13.5V6.5a1.5 1.5 0 0 1 3 0V11" />
    <path d="M11 11V4.5a1.5 1.5 0 0 1 3 0V11" />
    <path d="M14 11V5.5a1.5 1.5 0 0 1 3 0v6" />
    <path d="M17 11.5v-3a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1a6 6 0 0 1-4.7-2.3l-3.9-4.9a1.5 1.5 0 0 1 2.3-1.9L8 13.5" />
  </>
);

/** Two fingers and a thumb: five would blur at this size. */
const smallHand = (
  <>
    <path d="M15.6 12.5V6.6a1.45 1.45 0 0 1 2.9 0V11" />
    <path d="M18.5 11V7.6a1.45 1.45 0 0 1 2.9 0v6.9a4 4 0 0 1-4 4h-.3a4 4 0 0 1-3.2-1.6l-1-1.4a1.2 1.2 0 0 1 1.8-1.5l.9.9v-2.4" />
  </>
);

const SHAPES = {
  play: <path d="M7 4.8v14.4L19 12z" fill="currentColor" />,
  pause: (
    <>
      <rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" />
      <rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" />
    </>
  ),
  restart: (
    <>
      <path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5L4.5 8.8" />
      <path d="M4.5 4.5v4.3h4.3" />
    </>
  ),
  loop: (
    <>
      <path d="M4 11.5V10a3 3 0 0 1 3-3h13" />
      <path d="m17 4 3 3-3 3" />
      <path d="M20 12.5V14a3 3 0 0 1-3 3H4" />
      <path d="m7 20-3-3 3-3" />
    </>
  ),
  metronome: (
    <>
      <path d="M9 3.5h6L18.5 20h-13z" />
      <path d="M6.5 15.5h11" />
      <path d="M12 15.5 18.5 7" />
    </>
  ),
  "hand-right": hand,
  "hand-left": <g transform="matrix(-1 0 0 1 24 0)">{hand}</g>,
  "hands-both": (
    <>
      {smallHand}
      <g transform="matrix(-1 0 0 1 24 0)">{smallHand}</g>
    </>
  ),
  listen: (
    <>
      <path d="M4 14.5V12a8 8 0 0 1 16 0v2.5" />
      <rect x="3.5" y="13.5" width="4" height="6.5" rx="1.75" />
      <rect x="16.5" y="13.5" width="4" height="6.5" rx="1.75" />
    </>
  ),
  wait: (
    <>
      <path d="M6.5 3.5h11M6.5 20.5h11" />
      <path d="M8 3.5V7c0 2.4 4 3.4 4 5s-4 2.6-4 5v3.5M16 3.5V7c0 2.4-4 3.4-4 5s4 2.6 4 5v3.5" />
    </>
  ),
  tempo: (
    <>
      <path d="M5.2 18.5a8.5 8.5 0 1 1 13.6 0" />
      <path d="m12 13.5 4-4.5" />
      <circle cx="12" cy="13.5" r="1.25" fill="currentColor" />
    </>
  ),
  settings: (
    <>
      <path d="M4 7h8M18 7h2M4 17h2M12 17h8" />
      <circle cx="15" cy="7" r="2.75" />
      <circle cx="9" cy="17" r="2.75" />
    </>
  ),
  "chevron-left": <path d="m14.5 6-6 6 6 6" />,
  "chevron-right": <path d="m9.5 6 6 6-6 6" />,
  "chevron-down": <path d="m6 9.5 6 6 6-6" />,
  "chevron-up": <path d="m6 14.5 6-6 6 6" />,
  "arrow-left": <path d="M20 12H4.5M11 5.5 4.5 12l6.5 6.5" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  plus: <path d="M12 5v14M5 12h14" />,
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </>
  ),
  grid: (
    <>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
    </>
  ),
  sliders: (
    <>
      <path d="M4 8h9M19 8h1M4 16h1M11 16h9" />
      <circle cx="16" cy="8" r="2.5" />
      <circle cx="8" cy="16" r="2.5" />
    </>
  ),
  heart: (
    <path d="M12 20s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7.4 4.2 4.2 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" />
  ),
  people: (
    <>
      <circle cx="9.5" cy="8.5" r="3.5" />
      <path d="M3 19.5a6.5 6.5 0 0 1 13 0M15.5 5.3a3.5 3.5 0 0 1 0 6.4M18 14a6.5 6.5 0 0 1 3 5.5" />
    </>
  ),
  person: (
    <>
      <circle cx="12" cy="8.5" r="3.75" />
      <path d="M4.75 20a7.25 7.25 0 0 1 14.5 0" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="9.5" rx="2" />
      <path d="M8.25 10.5V8a3.75 3.75 0 0 1 7.5 0v2.5" />
    </>
  ),
  star: <path d="m12 4 2.4 5 5.5.7-4 3.8 1 5.5-4.9-2.7L7.1 19l1-5.5-4-3.8 5.5-.7z" />,
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11.2v5M12 7.8v.1" />
    </>
  ),
  upload: (
    <>
      <path d="M12 15.5V4.5M7.5 9 12 4.5 16.5 9" />
      <path d="M4.5 15.5V18a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-2.5" />
    </>
  ),
  piano: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M9 13v6M15 13v6" />
      <path d="M7.75 5v8h2.5V5M13.75 5v8h2.5V5" />
    </>
  ),
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  warning: (
    <>
      <path d="M12 4 2.8 19.5h18.4z" />
      <path d="M12 10v4.5M12 17v.01" />
    </>
  ),
  trash: (
    <>
      <path d="M4.5 6.5h15M9 6.5v-2h6v2" />
      <path d="m6.5 6.5.8 13h9.4l.8-13M10.3 10.5v5.5M13.7 10.5v5.5" />
    </>
  ),
  pencil: (
    <>
      <path d="m4.5 19.5.9-4L16 4.9a2 2 0 0 1 2.8 0l.3.3a2 2 0 0 1 0 2.8L8.5 18.6z" />
      <path d="m14 7 3 3" />
    </>
  ),
  more: (
    <>
      <circle cx="5.5" cy="12" r="1" fill="currentColor" />
      <circle cx="12" cy="12" r="1" fill="currentColor" />
      <circle cx="18.5" cy="12" r="1" fill="currentColor" />
    </>
  ),
  eye: (
    <>
      <path d="M2.8 12S6 5.8 12 5.8 21.2 12 21.2 12 18 18.2 12 18.2 2.8 12 2.8 12z" />
      <circle cx="12" cy="12" r="2.75" />
    </>
  ),
  "eye-off": (
    <>
      <path d="M6.6 7.6C4 9.3 2.8 12 2.8 12S6 18.2 12 18.2c1.7 0 3.2-.5 4.5-1.2M10 6c.6-.1 1.3-.2 2-.2 6 0 9.2 6.2 9.2 6.2s-.7 1.4-2.1 2.9" />
      <path d="m4 4 16 16" />
    </>
  ),
  note: (
    <>
      <ellipse cx="8.5" cy="17.5" rx="3.75" ry="2.9" />
      <path d="M12.25 17.5V4c.8 3 4.75 3.2 4.75 7" />
    </>
  ),
  target: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.25" />
      <circle cx="12" cy="12" r=".75" fill="currentColor" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof SHAPES;
export const ICON_NAMES = Object.keys(SHAPES) as IconName[];

/** Always decorative: the control around it carries the name. */
export function Icon({
  name,
  size = 20,
  className = "",
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
    >
      {SHAPES[name]}
    </svg>
  );
}

import type { CSSProperties } from "react";

/* CSS anchor positioning: the browser keeps floating parts attached and on screen, without JS. */

const nameOf = (id: string) => `--a${id.replace(/[^a-zA-Z0-9-]/g, "_")}`;

export const anchorName = (id: string) => ({ anchorName: nameOf(id) }) as CSSProperties;

/** `area` is a CSS position-area, for example "bottom span-left". */
export const anchorTo = (id: string, area: string) =>
  ({
    position: "fixed",
    inset: "auto",
    positionAnchor: nameOf(id),
    positionArea: area,
    positionTryFallbacks: "flip-block, flip-inline, flip-block flip-inline",
  }) as CSSProperties;

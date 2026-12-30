"use client";

import { useEffect, useRef } from "react";
import { StageView } from "./stage-view";
import type { PianoStageProps } from "./types";

export type { KeyMark, PianoStageProps, PressedKey } from "./types";

/** Falling notes, keys and hands as one instrument. Fills its parent, which sets the height. */
export default function PianoStage(props: PianoStageProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<StageView>(null);
  const latest = useRef(props);

  useEffect(() => {
    latest.current = props;
    view.current?.update(props);
  });

  useEffect(() => {
    const created = new StageView(host.current!, latest.current);
    view.current = created;
    return () => {
      view.current = null;
      created.dispose();
    };
  }, []);

  return (
    <div
      ref={host}
      role="img"
      aria-label="Piano keyboard with the notes to play and the fingers that play them"
      className="relative h-full w-full touch-none overflow-hidden bg-[#08090b] select-none"
    />
  );
}

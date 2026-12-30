/// <reference types="vite/client" />
"use client";

import { type Ref, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { PlayheadReader } from "@/lib/practice/playhead";
import type { HandSelection, Score, ScoreNote } from "@/lib/score/types";
import type { EngravedSheet, EngraveRequest } from "./engraving";
import { withFingering, withoutFingering } from "./fingering";
import { noteNames } from "./note-names";
import { type MeasureRange, SheetController } from "./sheet-controller";
import "./sheet.css";
import { SheetSkeleton } from "./sheet-skeleton";
import type { HeatLevel, NoteMark } from "./system-view";
import { writtenTimes } from "./written-times";

export type { NoteMark } from "./system-view";

export interface SheetHandle {
  mark(note: ScoreNote, mark: NoteMark): void;
  clearMarks(): void;
  /** Notes the learner must play now. */
  setGate(notes: ScoreNote[] | null): void;
  /** Trouble per bar after a pass. */
  heat(measures: { measure: number; level: HeatLevel }[] | null): void;
}

export interface SheetViewProps {
  musicxml: string;
  score: Score;
  playhead: PlayheadReader;
  hands: HandSelection;
  /** Practised bars, as performed measure indexes, both inclusive. */
  range: MeasureRange | null;
  onSelectRange?: (startMeasure: number, endMeasure: number) => void;
  onSeek?: (beat: number) => void;
  zoom?: number;
  showFingering?: boolean;
  /** Print each note's name in its notehead. */
  showNames?: boolean;
  ref?: Ref<SheetHandle>;
}

const RESIZE_PAUSE_MS = 160;
const sideMargin = (width: number) => (width < 560 ? 14 : 26);

/** Written so the bundler leaves Verovio's nine megabytes out of the server build. */
async function engrave(request: EngraveRequest, signal: AbortSignal): Promise<EngravedSheet> {
  if (import.meta.env.SSR) throw new Error("Engraving needs a browser");
  return (await import("./engraver-client")).engrave(request, signal);
}

export function SheetView({
  musicxml,
  score,
  playhead,
  hands,
  range,
  onSelectRange,
  onSeek,
  zoom = 1,
  showFingering = true,
  showNames = false,
  ref,
}: SheetViewProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const controller = useRef<SheetController | null>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");

  const printed = useMemo(
    () => (showFingering ? withFingering(musicxml, score) : withoutFingering(musicxml)),
    [musicxml, score, showFingering],
  );

  useEffect(() => {
    const element = scroller.current!;
    const sheet = new SheetController(element, playhead);
    controller.current = sheet;
    let pause = 0;
    const observer = new ResizeObserver(() => {
      const next = { width: element.clientWidth, height: element.clientHeight };
      if (!next.width || !next.height) return;
      sheet.resize();
      clearTimeout(pause);
      pause = window.setTimeout(
        () =>
          setSize((now) => (now?.width === next.width && now.height === next.height ? now : next)),
        RESIZE_PAUSE_MS,
      );
      // The first size is not a drag of the window edge: use it at once.
      setSize((now) => now ?? next);
    });
    observer.observe(element);
    return () => {
      clearTimeout(pause);
      observer.disconnect();
      sheet.destroy();
      controller.current = null;
    };
  }, [playhead]);

  useEffect(() => {
    if (!size) return;
    const aborted = new AbortController();
    const margin = sideMargin(size.width);
    engrave(
      {
        musicxml: printed,
        width: size.width - margin * 2,
        height: size.height - 24,
        zoom,
        names: showNames,
      },
      aborted.signal,
    ).then(
      (sheet) => {
        if (aborted.signal.aborted) return;
        controller.current?.show(score, sheet, writtenTimes(musicxml), margin);
        setStatus("ready");
      },
      (error: unknown) => {
        if (aborted.signal.aborted) return;
        console.error("Engraving failed", error);
        setStatus("failed");
      },
    );
    return () => aborted.abort();
  }, [printed, musicxml, score, size, zoom, showNames, playhead]);

  useEffect(() => {
    const sheet = controller.current;
    if (!sheet) return;
    sheet.onSelectRange = onSelectRange;
    sheet.onSeek = onSeek;
  }, [onSelectRange, onSeek, playhead]);
  useEffect(() => controller.current?.setHands(hands), [hands, playhead]);
  const names = useMemo(() => (showNames ? noteNames(score) : null), [score, showNames]);
  useEffect(() => controller.current?.setNames(names), [names, playhead]);
  const [startMeasure, endMeasure] = [range?.startMeasure, range?.endMeasure];
  useEffect(() => {
    controller.current?.setRange(
      startMeasure === undefined || endMeasure === undefined ? null : { startMeasure, endMeasure },
    );
  }, [startMeasure, endMeasure, playhead]);

  useImperativeHandle(
    ref,
    () => ({
      mark: (note, mark) => controller.current?.mark(note, mark),
      clearMarks: () => controller.current?.clearMarks(),
      setGate: (notes) => controller.current?.setGate(notes),
      heat: (measures) => controller.current?.heat(measures),
    }),
    [],
  );

  return (
    <section
      aria-label="Sheet music"
      aria-busy={status === "loading"}
      className="relative h-full min-h-0 w-full overflow-hidden bg-paper text-paper-ink"
    >
      <div
        ref={scroller}
        className="sheet-scroller absolute inset-0 overflow-x-hidden overflow-y-auto"
        style={{ visibility: status === "ready" ? "visible" : "hidden" }}
      />
      {status === "loading" && <SheetSkeleton />}
      {status === "failed" && (
        <p className="absolute inset-0 grid place-items-center p-6 text-center text-paper-soft">
          The sheet music could not be drawn. The piano still works.
        </p>
      )}
    </section>
  );
}

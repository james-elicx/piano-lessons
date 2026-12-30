"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { demoStudy, longStudy } from "@/components/sheet/demo-piece";
import type { MeasureRange } from "@/components/sheet/sheet-controller";
import { type SheetHandle, SheetView } from "@/components/sheet/sheet-view";
import { odeToJoy } from "@/lib/dev/fixture";
import { Playhead } from "@/lib/practice/playhead";
import { groupByOnset, TempoMap } from "@/lib/score/time";
import type { HandSelection, Score } from "@/lib/score/types";

const PIECES = { ode: odeToJoy, study: demoStudy, long: longStudy };
type PieceName = keyof typeof PIECES;
const button =
  "h-10 rounded-control bg-raised px-3 text-ink aria-pressed:bg-ink aria-pressed:text-room";

/** ?piece= ode, study, long or the file name of a starter. ?beat= ?hands= ?bars=2-4 ?names=1 ?w= ?h= ?play=1 */
export default function SheetDevPage() {
  const [query, setQuery] = useState<URLSearchParams | null>(null);
  useEffect(() => setQuery(new URLSearchParams(location.search)), []);
  return query && <SheetBench query={query} />;
}

function SheetBench({ query }: { query: URLSearchParams }) {
  const name = query.get("piece") ?? "ode";
  const [piece, setPiece] = useState<{ score: Score; musicxml: string } | null>(null);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const load = async () => {
      if (name in PIECES) return PIECES[name as PieceName]();
      const { importFile } = await import("@/lib/import");
      const response = await fetch(`/starters/${name}`);
      return importFile(name, await response.arrayBuffer());
    };
    load()
      .then(async ({ score, musicxml }) => {
        const { assignFingering } = await import("@/lib/fingering");
        setPiece({ musicxml, score: assignFingering(score) });
      })
      .catch((error: unknown) => setMessage(String(error)));
  }, [name]);

  if (!piece) return <p className="p-6">{message || "Loading the piece"}</p>;
  return <Bench query={query} {...piece} />;
}

function Bench({
  query,
  score,
  musicxml,
}: {
  query: URLSearchParams;
  score: Score;
  musicxml: string;
}) {
  const [playhead] = useState(() => new Playhead());
  const sheet = useRef<SheetHandle>(null);
  const [playing, setPlaying] = useState(query.get("play") === "1");
  const [speed, setSpeed] = useState(Number(query.get("speed") ?? 1));
  const [hands, setHands] = useState((query.get("hands") ?? "both") as HandSelection);
  const [fingering, setFingering] = useState(query.get("fingers") !== "0");
  const [names, setNames] = useState(query.get("names") === "1");
  const [zoom, setZoom] = useState(Number(query.get("zoom") ?? 1));
  const [range, setRange] = useState<MeasureRange | null>(() => {
    const [startMeasure, endMeasure] = (query.get("bars") ?? "").split("-").map(Number);
    return endMeasure ? { startMeasure, endMeasure } : null;
  });
  const readout = useRef<HTMLSpanElement>(null);
  const tempo = useMemo(() => new TempoMap(score.tempos), [score]);
  const groups = useMemo(() => groupByOnset(score.notes), [score]);

  useEffect(() => {
    playhead.set(Number(query.get("beat") ?? 0), false);
    const show = () => {
      if (readout.current) readout.current.textContent = playhead.beat.toFixed(2);
    };
    show();
    Object.assign(window, { sheetBench: { playhead, sheet, score } });
    return playhead.subscribe(show);
  }, [playhead, query, score]);

  useEffect(() => {
    if (!playing) {
      playhead.set(playhead.beat, false);
      return;
    }
    const from = range ? score.measures[range.startMeasure].onset : 0;
    const last = range ? score.measures[range.endMeasure] : null;
    const to = last ? last.onset + last.length : score.length;
    let previous = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const beat = tempo.toBeat(tempo.toSeconds(playhead.beat) + ((now - previous) / 1000) * speed);
      previous = now;
      playhead.set(beat >= to ? from : beat, true);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, speed, playhead, range, score, tempo]);

  const near = () => groups.findIndex((group) => group.beat >= playhead.beat - 0.01);
  const marks = () => {
    const kinds = ["good", "early", "late", "missed", "wrong-near"] as const;
    groups
      .slice(near(), near() + 15)
      .forEach((group, i) =>
        group.notes.forEach((note) => sheet.current?.mark(note, kinds[i % 5])),
      );
  };
  const heat = () =>
    sheet.current?.heat(
      score.measures.map(({ index }) => ({
        measure: index,
        level: ([0, 1, 2, 3] as const)[index % 4],
      })),
    );

  const [width, height] = [query.get("w"), query.get("h")];
  return (
    <main className="flex h-dvh flex-col gap-3">
      <div
        style={{ width: width ? `${width}px` : "100%", height: `${height ?? 380}px` }}
        id="sheet"
      >
        <SheetView
          ref={sheet}
          musicxml={musicxml}
          score={score}
          playhead={playhead}
          hands={hands}
          range={range}
          onSelectRange={(startMeasure, endMeasure) => setRange({ startMeasure, endMeasure })}
          onSeek={(beat) => playhead.set(beat, playing)}
          zoom={zoom}
          showFingering={fingering}
          showNames={names}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2 px-4">
        <button className={button} onClick={() => setPlaying(!playing)}>
          {playing ? "Pause" : "Play"}
        </button>
        <label className="flex items-center gap-2">
          Speed
          <input
            type="range"
            min={0.25}
            max={4}
            step={0.25}
            value={speed}
            onChange={(e) => setSpeed(+e.target.value)}
          />
        </label>
        <label className="flex items-center gap-2">
          Size
          <input
            type="range"
            min={0.7}
            max={1.6}
            step={0.1}
            value={zoom}
            onChange={(e) => setZoom(+e.target.value)}
          />
        </label>
        {(["left", "both", "right"] as const).map((value) => (
          <button
            key={value}
            className={button}
            aria-pressed={hands === value}
            onClick={() => setHands(value)}
          >
            {value}
          </button>
        ))}
        <button
          className={button}
          aria-pressed={fingering}
          onClick={() => setFingering(!fingering)}
        >
          Fingers
        </button>
        <button className={button} aria-pressed={names} onClick={() => setNames(!names)}>
          Names
        </button>
        <button className={button} onClick={() => setRange(null)}>
          All bars
        </button>
        <button className={button} onClick={marks}>
          Marks
        </button>
        <button
          className={button}
          onClick={() => sheet.current?.setGate(groups[near()]?.notes ?? null)}
        >
          Gate
        </button>
        <button className={button} onClick={heat}>
          Heat
        </button>
        <button
          className={button}
          onClick={() => {
            sheet.current?.clearMarks();
            sheet.current?.setGate(null);
            sheet.current?.heat(null);
          }}
        >
          Clear
        </button>
        <span ref={readout} className="tabular-nums" />
      </div>
    </main>
  );
}

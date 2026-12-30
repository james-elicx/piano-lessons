"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getReading } from "@/lib/library/store";
import { LEARNING_ORDER } from "@/lib/reading/notes";
import { knownNotes, litKeys, NEW_READING, type Reading } from "@/lib/reading/progress";
import { LOOKS_LIKE_BUTTON, TILE } from "./tile";
import { TARGET } from "./piece-card";

const KEYS = LEARNING_ORDER.map(({ midi }) => midi);
const LOWEST = Math.min(...KEYS);
const HIGHEST = Math.max(...KEYS);
const isBlack = (midi: number) => [1, 3, 6, 8, 10].includes(midi % 12);

/** The keys whose notes the learner can read, on a piano of the size the drill teaches. */
function LitPiano({ lit, className }: { lit: ReadonlySet<number>; className: string }) {
  const all = Array.from({ length: HIGHEST - LOWEST + 1 }, (_, i) => LOWEST + i);
  const white = all.filter((midi) => !isBlack(midi));
  const x = (midi: number) => white.filter((key) => key < midi).length * 10;
  return (
    <svg
      viewBox={`0 0 ${white.length * 10} 40`}
      aria-hidden
      preserveAspectRatio="none"
      className={className}
    >
      {white.map((midi) => (
        <rect
          key={midi}
          x={x(midi) + 0.5}
          y={0}
          width={9}
          height={40}
          rx={1.5}
          className={lit.has(midi) ? "fill-ink" : "fill-ink/15"}
        />
      ))}
      {all.filter(isBlack).map((midi) => (
        <rect
          key={midi}
          x={x(midi) - 3}
          y={0}
          width={6}
          height={24}
          rx={1}
          strokeWidth={1}
          className={`stroke-panel ${lit.has(midi) ? "fill-soft" : "fill-panel"}`}
        />
      ))}
    </svg>
  );
}

/** The way to the reading drill, with what has been learned there. `wide` when it is on its own. */
export function ReadingTile({ given, wide = false }: { given: Reading | null; wide?: boolean }) {
  const [reading, setReading] = useState(given);
  const [fromServer] = useState(given !== null);
  useEffect(() => {
    if (fromServer) return;
    getReading().then(setReading, () => setReading(NEW_READING));
  }, [fromServer]);
  const known = reading ? knownNotes(reading).length : 0;
  const lit = reading ? litKeys(reading) : new Set<number>();
  const link = (
    <Link href="/read" className={TARGET}>
      Find the note
    </Link>
  );
  const start = (
    <span
      aria-hidden="true"
      className={`${LOOKS_LIKE_BUTTON} bg-raised ${wide ? "border border-line" : ""}`}
    >
      Start
    </span>
  );
  if (!wide)
    return (
      <section aria-labelledby="reading-title" className={`${TILE} min-h-17.5 pl-3.5`}>
        <div className="@container min-w-0 flex-1">
          <div className="@sm:flex @sm:items-center @sm:justify-between @sm:gap-4">
            <div className="flex min-w-0 items-baseline justify-between gap-3 @sm:block">
              <h2 id="reading-title" className="text-[15.5px] font-semibold whitespace-nowrap">
                {link}
              </h2>
              <p className="truncate text-[13px] text-soft tabular-nums">
                {known ? `${known} of ${LEARNING_ORDER.length} notes known` : "Learn to read"}
              </p>
            </div>
            <LitPiano lit={lit} className="mt-1 h-7 w-full shrink-0 @sm:mt-0 @sm:h-9 @sm:w-65" />
          </div>
        </div>
        {start}
      </section>
    );
  return (
    <section
      aria-labelledby="reading-title"
      className={`${TILE} flex-wrap gap-x-6 gap-y-2 px-4! py-3!`}
    >
      <div className="min-w-48 flex-1">
        <h2 id="reading-title" className="font-semibold">
          {link}
        </h2>
        <p className="text-sm text-soft">
          {known
            ? `You can read ${known} of ${LEARNING_ORDER.length} notes. Their keys are lit.`
            : "Learn to read music, about a minute a round."}
        </p>
      </div>
      <LitPiano lit={lit} className="h-10 w-72 max-sm:order-last max-sm:w-full" />
      {start}
    </section>
  );
}

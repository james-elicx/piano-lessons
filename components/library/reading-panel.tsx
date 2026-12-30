"use client";

import { useEffect, useState } from "react";
import { ButtonLink } from "@/components/ui/button";
import { getReading } from "@/lib/library/store";
import { LEARNING_ORDER } from "@/lib/reading/notes";
import { knownNotes, litKeys, NEW_READING, type Reading } from "@/lib/reading/progress";

const KEYS = LEARNING_ORDER.map(({ midi }) => midi);
const LOWEST = Math.min(...KEYS);
const HIGHEST = Math.max(...KEYS);
const isBlack = (midi: number) => [1, 3, 6, 8, 10].includes(midi % 12);

/** The keys whose notes the learner can read, on a piano of the size the drill teaches. */
function LitPiano({ lit }: { lit: ReadonlySet<number> }) {
  const all = Array.from({ length: HIGHEST - LOWEST + 1 }, (_, i) => LOWEST + i);
  const white = all.filter((midi) => !isBlack(midi));
  const x = (midi: number) => white.filter((key) => key < midi).length * 10;
  return (
    <svg
      viewBox={`0 0 ${white.length * 10} 40`}
      aria-hidden
      className="h-11 w-full max-w-80 shrink-0 sm:w-80"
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

/** The way to the reading drill, with what has been learned there. */
export function ReadingPanel({ given }: { given: Reading | null }) {
  const [reading, setReading] = useState(given);
  const [fromServer] = useState(given !== null);
  useEffect(() => {
    if (fromServer) return;
    getReading().then(setReading, () => setReading(NEW_READING));
  }, [fromServer]);
  const known = reading ? knownNotes(reading).length : 0;
  return (
    <section
      aria-labelledby="reading-title"
      className="flex flex-wrap items-center gap-x-8 gap-y-4 rounded-card border border-line bg-panel px-5 py-4"
    >
      <div className="min-w-60 flex-1">
        <h2 id="reading-title" className="font-semibold">
          Learn to read the notes
        </h2>
        <p className="mt-0.5 text-sm text-soft">
          {known
            ? `You can read ${known} of ${LEARNING_ORDER.length} notes. Their keys are lit.`
            : "A note appears, you find its key. About a minute a round."}
        </p>
      </div>
      <LitPiano lit={reading ? litKeys(reading) : new Set()} />
      <ButtonLink href="/read">Find the note</ButtonLink>
    </section>
  );
}

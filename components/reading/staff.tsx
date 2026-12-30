"use client";

import { useEffect, useRef, useState } from "react";
import { prettyName } from "@/components/stage/colours";
import type { Hint } from "@/lib/reading/hints";
import { signOf, staffStep, type StaffNote } from "@/lib/reading/notes";
import type { Answer } from "@/lib/reading/round";
import type { Hand } from "@/lib/score/types";
import { GLYPHS } from "./glyphs";

/** Everything here is measured in staff spaces: the gap between two lines is 1. */
const HEIGHT = 20.6;
const NARROWEST = 21;
const TOP: Record<Hand, number> = { right: 3.7, left: 12.7 };
/** `staffStep` of the top line: F5 on the upper staff, A3 on the lower. */
const TOP_STEP: Record<Hand, number> = { right: 38, left: 26 };
const AFTER_CLEF = 6;
const BETWEEN = 5.5;
const HEAD = { rx: 0.8, ry: 0.6 };
const GLYPH = "scale(0.004 -0.004)";

const yOf = (hand: Hand, step: number) => TOP[hand] + (TOP_STEP[hand] - step) / 2;
const heightOf = (note: StaffNote) => yOf(note.hand, staffStep(note.name));
const inkOf = (hand: Hand) => `var(--color-${hand}-deep)`;

/** Short lines for notes above and below the staff. */
function ledgers({ hand, name }: StaffNote): number[] {
  const step = staffStep(name);
  const [top, bottom] = [TOP_STEP[hand], TOP_STEP[hand] - 8];
  const lines: number[] = [];
  for (let line = top + 2; line <= step; line += 2) lines.push(line);
  for (let line = bottom - 2; line >= step; line -= 2) lines.push(line);
  return lines.map((line) => yOf(hand, line));
}

function Note({ note, colour, named }: { note: StaffNote; colour: string; named: boolean }) {
  const y = heightOf(note);
  const up = staffStep(note.name) < TOP_STEP[note.hand] - 4;
  const sign = signOf(note);
  const name = prettyName(note.name);
  const stem = up ? HEAD.rx - 0.06 : 0.06 - HEAD.rx;
  return (
    <g style={{ color: colour }} fill="currentColor" stroke="none">
      {ledgers(note).map((line) => (
        <line
          key={line}
          x1={-1.25}
          x2={1.25}
          y1={line}
          y2={line}
          stroke="var(--color-paper-ink)"
          strokeWidth={0.14}
        />
      ))}
      <line
        x1={stem}
        x2={stem}
        y1={y}
        y2={y + (up ? -3.4 : 3.4)}
        stroke="currentColor"
        strokeWidth={0.13}
      />
      <ellipse cy={y} rx={named && name.length > 1 ? 0.98 : HEAD.rx} ry={HEAD.ry} />
      {sign !== 0 && (
        <path
          transform={`translate(-2.15 ${y}) ${GLYPH}`}
          d={sign > 0 ? GLYPHS.sharp : GLYPHS.flat}
        />
      )}
      {named && (
        <text
          y={y + 0.34}
          fontSize={0.96}
          fontWeight={700}
          textAnchor="middle"
          fill="var(--color-paper)"
        >
          {name}
        </text>
      )}
    </g>
  );
}

/** The way from a known note, one numbered dot for each line and space. */
function Stairs({ hint, note, room }: { hint: Hint; note: StaffNote; room: number }) {
  if (!hint.from) return null;
  const count = Math.abs(hint.steps);
  const width = Math.min(2.6, room / count);
  const start = staffStep(hint.from.name);
  return (
    <g data-testid="stairs">
      <g transform={`translate(${-count * width} 0)`}>
        <Note note={hint.from} colour="var(--color-paper-soft)" named />
      </g>
      {Array.from({ length: count - 1 }, (_, i) => {
        const y = yOf(note.hand, start + (i + 1) * Math.sign(hint.steps));
        return (
          <g key={i} transform={`translate(${(i + 1 - count) * width} ${y})`}>
            <circle
              r={0.5}
              fill="var(--color-paper)"
              stroke="var(--color-paper-soft)"
              strokeWidth={0.09}
            />
            <text
              y={0.24}
              fontSize={0.7}
              fontWeight={600}
              textAnchor="middle"
              fill="var(--color-paper-soft)"
            >
              {i + 1}
            </text>
          </g>
        );
      })}
    </g>
  );
}

const SHOWN_AHEAD = [1, 0.3, 0.18, 0.09];

/**
 * Both staves, large, with the notes of a round moving past one place. A note shows its name once it
 * has been found. Drawn here and not by Verovio, because it moves and there is no bar to lay out.
 */
export function ReadingStaff({
  notes,
  index,
  answers,
  hint,
  named,
}: {
  notes: readonly StaffNote[];
  /** The note at the marked place. */
  index: number;
  answers: readonly Answer[];
  hint: Hint | null;
  /** Show the name of the note that is up. */
  named: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = box.current!;
    const measure = () => {
      const { clientWidth, clientHeight } = element;
      if (clientWidth && clientHeight)
        setWidth(Math.max(NARROWEST, (clientWidth / clientHeight) * HEIGHT));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const here = Math.max(AFTER_CLEF + 6, width * 0.4);
  const current = notes[index];
  return (
    <div ref={box} className="h-full w-full">
      {width > 0 && (
        <svg
          role="img"
          aria-label={
            current
              ? `A note for the ${current.hand} hand on the staff`
              : "An empty staff for both hands"
          }
          viewBox={`0 0 ${width} ${HEIGHT}`}
          className="block h-full w-full font-sans"
        >
          <g stroke="var(--color-paper-ink)" strokeWidth={0.11}>
            {(["right", "left"] as const).flatMap((hand) =>
              [0, 1, 2, 3, 4].map((line) => (
                <line
                  key={`${hand}${line}`}
                  x1={0.8}
                  x2={width - 0.8}
                  y1={TOP[hand] + line}
                  y2={TOP[hand] + line}
                />
              )),
            )}
            <line x1={0.8} x2={0.8} y1={TOP.right} y2={TOP.left + 4} strokeWidth={0.18} />
          </g>
          <g fill="var(--color-paper-ink)">
            <path transform={`translate(1.6 ${TOP.right + 3}) ${GLYPH}`} d={GLYPHS.trebleClef} />
            <path transform={`translate(1.6 ${TOP.left + 1}) ${GLYPH}`} d={GLYPHS.bassClef} />
          </g>
          {current && (
            <rect
              data-testid="here"
              data-note={current.id}
              x={here - 1.7}
              y={heightOf(current) - 1.2}
              width={3.4}
              height={2.4}
              rx={1.2}
              fill={current.hand === "right" ? "#ffd2a6" : "#bcd8ff"}
            />
          )}
          {current && hint && (
            <g transform={`translate(${here} 0)`}>
              <Stairs hint={hint} note={current} room={here - AFTER_CLEF - 0.5} />
            </g>
          )}
          <g
            className="transition-transform duration-200 ease-out"
            style={{ transform: `translateX(${here - index * BETWEEN}px)` }}
          >
            {notes.map((note, i) => {
              const ahead = i - index;
              const x = here + ahead * BETWEEN;
              const past = ahead < 0;
              // What is left of the clef's edge, or in the way of the counting dots, is gone.
              const opacity = past
                ? x < AFTER_CLEF + 0.5 || (hint?.from && ahead > -3)
                  ? 0
                  : 0.55
                : (SHOWN_AHEAD[ahead] ?? 0);
              if (Math.abs(ahead) > 12) return null;
              const clean = answers[i]?.clean;
              return (
                <g
                  key={i}
                  transform={`translate(${i * BETWEEN} 0)`}
                  opacity={opacity}
                  className="transition-opacity duration-200"
                >
                  <Note
                    note={note}
                    colour={
                      ahead === 0
                        ? inkOf(note.hand)
                        : past && clean
                          ? "#15794a"
                          : "var(--color-paper-ink)"
                    }
                    named={past || (ahead === 0 && named)}
                  />
                </g>
              );
            })}
          </g>
        </svg>
      )}
    </div>
  );
}

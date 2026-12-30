"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/controls";
import { Icon } from "@/components/ui/icon";
import type { Round } from "@/lib/reading/plan";
import type { RoundSource } from "@/lib/reading/progress";
import type { Outcome } from "./session";

const SOURCES = [
  { value: "mix", label: "Both" },
  { value: "pieces", label: "My pieces" },
  { value: "random", label: "Random notes" },
] as const satisfies readonly { value: RoundSource; label: string }[];

const listOf = (names: readonly string[]) =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

function headline(round: Round, title: string | null, { clean, asked }: Outcome) {
  if (round.kind === "tune" && title) return `You just read ${title}`;
  if (!asked) return "Round done";
  return clean === asked ? "Every note right first time" : `${clean} of ${asked} right first time`;
}

function details(round: Round, { clean, asked, usualMs, learned, hard }: Outcome): string {
  const parts: string[] = [];
  if (round.kind === "tune") {
    const { opening, bars, hand } = round.tune;
    parts.push(`That was ${opening ? "the start, " : ""}${bars} of the ${hand} hand.`);
    if (asked)
      parts.push(
        clean === asked
          ? "Every note was right first time."
          : `${clean} of ${asked} notes were right first time.`,
      );
  }
  if (usualMs !== null)
    parts.push(`You usually found a note in ${(usualMs / 1000).toFixed(1)} seconds.`);
  if (learned.length)
    parts.push(`${listOf(learned)} ${learned.length === 1 ? "is" : "are"} now lit on your piano.`);
  if (hard) parts.push(`${hard} will come back more often.`);
  return parts.join(" ");
}

function Card({ children }: { children: ReactNode }) {
  return (
    <section
      aria-live="polite"
      className="w-full max-w-3xl rounded-card border border-line bg-panel p-5 shadow-2xl shadow-black/60 sm:p-6"
    >
      {children}
    </section>
  );
}

function Source({
  value,
  note,
  onChange,
}: {
  value: RoundSource;
  note: string;
  onChange: (source: RoundSource) => void;
}) {
  return (
    <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-4">
      <span className="text-sm font-medium">Notes from</span>
      <Segmented label="Notes from" value={value} options={SOURCES} onChange={onChange} />
      <p className="min-w-52 flex-1 text-sm text-soft">{note}</p>
    </div>
  );
}

/** Before the first round. */
export function StartCard({
  first,
  onStart,
  ...source
}: {
  /** Nothing has been read yet. */
  first: boolean;
  onStart: () => void;
  value: RoundSource;
  note: string;
  onChange: (source: RoundSource) => void;
}) {
  return (
    <Card>
      <h1 className="text-xl font-semibold">Find the note</h1>
      <p className="mt-1.5 max-w-prose text-soft">
        {first
          ? "A note appears on the sheet, and you find its key. New notes come with their name, so you can start without knowing any. Once you find a note quickly, its key lights up."
          : "Find each note on your piano. A key lights up once you find its note quickly."}
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button variant="primary" shortcut="Enter" onClick={onStart}>
          Start
        </Button>
        <p className="text-sm text-faint">Or press middle C, the marked key</p>
      </div>
      <Source {...source} />
    </Card>
  );
}

/** After a round: what it was, how it went, and the next one. */
export function RoundCard({
  round,
  title,
  outcome,
  onNext,
  onReplay,
  onPractise,
  ...source
}: {
  round: Round;
  /** Of the piece the tune was from. */
  title: string | null;
  outcome: Outcome;
  onNext: () => void;
  onReplay: () => void;
  onPractise: () => void;
  value: RoundSource;
  note: string;
  onChange: (source: RoundSource) => void;
}) {
  return (
    <Card>
      <h1 className="flex items-center gap-2 text-xl font-semibold">
        {outcome.learned.length > 0 && (
          <span className="text-good">
            <Icon name="check" size={24} />
          </span>
        )}
        {headline(round, title, outcome)}
      </h1>
      <p className="mt-1.5 text-soft">{details(round, outcome)}</p>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <Button variant="primary" shortcut="Enter" onClick={onNext}>
          Next round
        </Button>
        {round.kind === "tune" && (
          <>
            <Button icon="listen" onClick={onReplay}>
              Hear it again
            </Button>
            <Button onClick={onPractise}>Practise this piece</Button>
          </>
        )}
        <p className="ml-auto text-sm text-faint">Or press middle C</p>
      </div>
      <Source {...source} />
    </Card>
  );
}

"use client";

import { useCallback, useSyncExternalStore } from "react";
import { Icon } from "@/components/ui/icon";
import { describePosition, type HandPosition, nextMove, positionAt } from "@/lib/fingering";
import type { PlayheadReader } from "@/lib/practice/playhead";
import { inHand } from "@/lib/score/time";
import type { Hand, HandSelection } from "@/lib/score/types";

/** Beats before a move at which it is announced. */
const NOTICE_BEATS = 3;

function Cue({
  hand,
  positions,
  playhead,
  endBeat,
}: {
  hand: Hand;
  positions: readonly HandPosition[];
  playhead: PlayheadReader;
  endBeat: number;
}) {
  // Both reads return the same object until the position changes, so this renders only on a move.
  const now = useSyncExternalStore(
    playhead.subscribe,
    useCallback(
      () => positionAt(positions, hand, playhead.beat) ?? nextMove(positions, hand, playhead.beat),
      [positions, hand, playhead],
    ),
  );
  const next = useSyncExternalStore(
    playhead.subscribe,
    useCallback(() => {
      const move = nextMove(positions, hand, playhead.beat);
      const soon = move && move.startBeat - playhead.beat <= NOTICE_BEATS;
      return soon && move.startBeat < endBeat ? move : null;
    }, [positions, hand, playhead, endBeat]),
  );
  if (!now) return null;
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <span className={hand === "left" ? "text-[var(--color-left)]" : "text-[var(--color-right)]"}>
        <Icon name={hand === "left" ? "hand-left" : "hand-right"} size={26} />
      </span>
      <span className="min-w-0 leading-snug">
        <span className="block truncate font-medium">{describePosition(now)}</span>
        {next && next !== now && (
          <span className="block truncate text-sm text-soft">
            Next: {lowerFirst(describePosition(next))}
          </span>
        )}
      </span>
    </div>
  );
}

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** Where each practised hand sits now, and the next move just before it happens. */
export function HandCues({
  hands,
  ...rest
}: {
  hands: HandSelection;
  positions: readonly HandPosition[];
  playhead: PlayheadReader;
  endBeat: number;
}) {
  return (
    <div className="flex min-w-0 gap-8">
      {(["left", "right"] as const).map((hand) =>
        inHand(hand, hands) ? <Cue key={hand} hand={hand} {...rest} /> : null,
      )}
    </div>
  );
}

import type { Score } from "@/lib/score/types";
import { analyseBars, loadOf } from "./analyse";

/** How hard a whole piece is, from first steps to advanced. */
export type Level = 1 | 2 | 3 | 4;

export const LEVEL_NAMES = ["First steps", "Beginner", "Intermediate", "Advanced"] as const;

/** An estimate for music nobody has graded: speed, stretches, leaps and how independent the hands are. */
export function levelOf(score: Score): Level {
  const bars = analyseBars(score);
  if (!bars.length) return 1;
  return levelOfLoad(loadOf(score, bars));
}

/** Cut where 1,150 popular MuseScore pieces divide best between the grades given there. */
export function levelOfLoad(load: number): Level {
  if (load < 1.7) return 1;
  if (load < 3.4) return 2;
  return load < 5.4 ? 3 : 4;
}

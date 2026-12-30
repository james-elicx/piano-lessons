import { prettyName } from "@/components/stage/colours";
import type { Score } from "@/lib/score/types";

/**
 * What to print in each notehead, by the `id` of its <note>. Only notes the learner has to strike
 * get one: a name on the end of a tie would ask for the key again.
 */
export function noteNames(score: Score): Map<string, string> {
  const names = new Map<string, string>();
  for (const { sourceId, name, grace } of score.notes)
    if (!grace) names.set(sourceId, prettyName(name));
  return names;
}

import type { HandSelection, Hand, Score } from "@/lib/score/types";
import type { LessonStep, StepGoal } from "./types";
import { type Bar, type Difficulty, HANDS, handLoad, momentsOf, otherHand } from "./analyse";
import { barRange, endOf, isPickup } from "./bars";
import { type KnownHands, handText, handTitle, listenText, togetherText } from "./copy";
import { closestEarlier, type Likeness, type Span } from "./sections";

export interface Passage extends Span {
  id: string;
  difficulty: Difficulty;
  sameAs: string | null;
}

/** Speeds for playing in time, slowest first. The last one is always full speed. */
const LADDER: Record<Difficulty, number[]> = {
  1: [0.75, 1],
  2: [0.75, 1],
  3: [0.6, 0.8, 1],
  4: [0.5, 0.75, 1],
  5: [0.5, 0.75, 1],
};
/** While the app waits, speed only sets how fast the playhead moves from note to note. */
const WAIT_SPEED: Record<Difficulty, number> = { 1: 0.75, 2: 0.75, 3: 0.6, 4: 0.5, 5: 0.5 };

/** With more new passages than this, each one gets fewer runs so the lesson stays finite. */
const MANY_PASSAGES = 10;

const HEARD: StepGoal = { accuracy: 0, timing: 0, passes: 1 };
const RIGHT_NOTES: StepGoal = { accuracy: 0.9, timing: 0, passes: 1 };
const RIGHT_NOTES_TWICE: StepGoal = { ...RIGHT_NOTES, passes: 2 };
const GETTING_THERE: StepGoal = { accuracy: 0.85, timing: 0.5, passes: 1 };
const IN_TIME: StepGoal = { accuracy: 0.9, timing: 0.6, passes: 1 };

const percent = (speed: number) => `${Math.round(speed * 100)}%`;
const inTimeTitle = (speed: number) => (speed === 1 ? "Full speed" : `In time, ${percent(speed)}`);

export function planSteps(score: Score, bars: readonly Bar[], passages: readonly Passage[]) {
  return passages.map((passage, index) => {
    const steps = passageSteps(score, bars, passages, index);
    if (index === passages.length - 1) steps.push(...performSteps(score, bars, passages));
    return steps;
  });
}

type StepDraft = Pick<LessonStep, "kind" | "title" | "instruction" | "mode" | "speed" | "goal"> & {
  hands: HandSelection;
  span?: Span;
};

function passageSteps(
  score: Score,
  bars: readonly Bar[],
  passages: readonly Passage[],
  index: number,
): LessonStep[] {
  const passage = passages[index];
  const { difficulty } = passage;
  const own = bars.slice(passage.first, passage.last + 1);
  const hands = handsIn(own);
  const step = (draft: StepDraft) => makeStep(score, passage, draft);
  const manyPassages = passages.filter((other) => !other.sameAs).length > MANY_PASSAGES;
  const waitSpeed = WAIT_SPEED[difficulty];

  if (passage.sameAs) {
    const original = passages.find((other) => other.id === passage.sameAs)!;
    const earlier = barRange(score, original.first, original.last);
    const repeated = barRange(score, passage.first, passage.last) === earlier;
    return [
      step({
        kind: hands === "both" ? "together" : "hand",
        title: hands === "both" ? "Hands together" : handTitle(hands),
        instruction: repeated
          ? "You have already learned these bars. Play them once more to check."
          : `The same notes as ${earlier}. Play them once to check.`,
        mode: "wait",
        hands,
        speed: waitSpeed,
        goal: RIGHT_NOTES,
      }),
    ];
  }

  const steps: LessonStep[] = [];
  const like = closestEarlier(bars, passage, HANDS);
  if (like?.changed.length !== 0)
    steps.push(
      step({
        kind: "listen",
        title: "Listen and watch",
        instruction: listenText(score, passage, like, isPickup(score, passage.first)),
        mode: "listen",
        hands: "both",
        speed: 1,
        goal: HEARD,
      }),
    );

  if (hands !== "both") {
    const likeness = closestEarlier(bars, passage, [hands]);
    steps.push(
      step({
        kind: "hand",
        title: handTitle(hands),
        instruction: handText(score, own, hands, likeness, true),
        mode: "wait",
        hands,
        speed: waitSpeed,
        goal: difficulty >= 3 ? RIGHT_NOTES_TWICE : RIGHT_NOTES,
      }),
    );
  } else {
    const loads = { right: handLoad(score, own, "right"), left: handLoad(score, own, "left") };
    const harder: Hand = loads.left > loads.right + 0.05 ? "left" : "right";
    const known: KnownHands = { right: null, left: null };
    for (const hand of [harder, otherHand(harder)]) {
      const likeness = closestEarlier(bars, passage, [hand]);
      if (likeness?.changed.length === 0) known[hand] = likeness.from;
      if (canSkipAlone(own, hand, hand === harder, difficulty, likeness)) continue;
      steps.push(
        step({
          kind: "hand",
          title: handTitle(hand),
          instruction: handText(score, own, hand, likeness, false),
          mode: "wait",
          hands: hand,
          speed: waitSpeed,
          goal: RIGHT_NOTES,
        }),
      );
      if (hand === harder && difficulty >= 4 && !manyPassages)
        steps.push(
          step({
            kind: "tempo",
            title: `${handTitle(hand)} in time, 60%`,
            instruction: `This is the harder hand here. Get it steady with the beat before you add the ${otherHand(hand)}.`,
            mode: "tempo",
            hands: hand,
            speed: 0.6,
            goal: GETTING_THERE,
          }),
        );
    }
    steps.push(
      step({
        kind: "together",
        title: "Hands together",
        instruction: togetherText(score, own, known),
        mode: "wait",
        hands,
        speed: waitSpeed,
        goal: difficulty >= 3 ? RIGHT_NOTES_TWICE : RIGHT_NOTES,
      }),
    );
  }

  const join = index > 0 ? joinStep(score, bars, passages, index) : null;
  // The run through the whole piece, or an easy join at full speed, already covers the last rung.
  const coveredElsewhere = passages.length === 1 || (join?.speed === 1 && join.mode === "tempo");
  const ladder = LADDER[difficulty].filter(
    (_, rung, all) =>
      !(coveredElsewhere && rung === all.length - 1) &&
      !(manyPassages && rung > 0 && rung < all.length - 1),
  );
  ladder.forEach((speed, rung) =>
    steps.push(
      step({
        kind: "tempo",
        title: inTimeTitle(speed),
        instruction: tempoText(speed, rung === 0),
        mode: "tempo",
        hands,
        speed,
        goal: speed === 1 ? IN_TIME : GETTING_THERE,
      }),
    ),
  );
  if (join) steps.push(join);
  return steps;
}

function tempoText(speed: number, first: boolean) {
  if (speed === 1) return "Now at the written speed. Keep going if you miss a note.";
  return first
    ? "The music no longer waits. Play with the beat and keep going if you miss a note."
    : "A little faster. Keep the beat even rather than rushing the easy bars.";
}

/** A hand step earns its place only when the hand has something new to learn. */
function canSkipAlone(
  own: readonly Bar[],
  hand: Hand,
  isHarder: boolean,
  difficulty: Difficulty,
  likeness: Likeness | null,
) {
  const changed = likeness ? likeness.changed.length / own.length : 1;
  if (changed === 0 || (changed <= 0.25 && difficulty <= 2)) return true;
  if (isHarder) return false;
  const moments = momentsOf(own, hand);
  const single = moments.every((group) => group.notes.length <= 2);
  return single && (moments.length <= 2 || (difficulty <= 2 && moments.length <= own.length));
}

function joinStep(
  score: Score,
  bars: readonly Bar[],
  passages: readonly Passage[],
  index: number,
): LessonStep {
  const passage = passages[index];
  const previous = passages[index - 1];
  const length = previous.last - previous.first + 1;
  // Out of a long passage only the run-up matters.
  const first = length > 6 ? previous.last - 3 : previous.first;
  const span = { first, last: passage.last };
  const difficulty = Math.max(passage.difficulty, previous.difficulty) as Difficulty;
  const whole = span.first === 0 && span.last === bars.length - 1;
  const waits = difficulty === 5;
  const speed = waits ? WAIT_SPEED[5] : whole ? 0.75 : { 1: 1, 2: 1, 3: 0.8, 4: 0.6 }[difficulty]!;
  const from = barRange(score, span.first, previous.last);
  const into = barRange(score, passage.first, passage.last);
  return makeStep(score, passage, {
    kind: "join",
    title: `Join ${from} to ${into}`,
    instruction: waits
      ? "Play across the join without stopping to look for the next hand position."
      : speed === 1
        ? "Play both parts at full speed and cross the join without a gap."
        : `Play both parts in time at ${percent(speed)} and cross the join without a gap.`,
    mode: waits ? "wait" : "tempo",
    hands: handsIn(bars.slice(span.first, span.last + 1)),
    speed,
    goal: waits ? RIGHT_NOTES : speed === 1 ? IN_TIME : GETTING_THERE,
    span,
  });
}

function performSteps(score: Score, bars: readonly Bar[], passages: readonly Passage[]) {
  const passage = passages.at(-1)!;
  const span = { first: 0, last: bars.length - 1 };
  const hardest = Math.max(...passages.map((other) => other.difficulty));
  const slower = hardest >= 4 ? 0.6 : 0.75;
  const last = passages.at(-2);
  // With one or two passages the learner has just played the whole piece slowly.
  const speeds = !last || (passages.length === 2 && last.last - last.first < 6) ? [1] : [slower, 1];
  return speeds.map((speed) =>
    makeStep(score, passage, {
      kind: "perform",
      title: speed === 1 ? "Whole piece, full speed" : `Whole piece, ${percent(speed)}`,
      instruction:
        speed === 1
          ? "Play it from start to finish as you would for someone listening."
          : "Play from start to finish without stopping, even if a note goes wrong.",
      mode: "tempo",
      hands: handsIn(bars),
      speed,
      goal: speed === 1 ? { ...IN_TIME, timing: 0.55 } : GETTING_THERE,
      span,
    }),
  );
}

function handsIn(bars: readonly Bar[]): HandSelection {
  const [right, left] = HANDS.map((hand) => bars.some((bar) => bar.moments[hand].length));
  return right && left ? "both" : left ? "left" : "right";
}

function makeStep(score: Score, passage: Passage, { span = passage, ...draft }: StepDraft) {
  const id = [passage.id, draft.kind, draft.hands, draft.mode, Math.round(draft.speed * 100)];
  return {
    id: id.join(":"),
    sectionId: passage.id,
    ...draft,
    startBeat: score.measures[span.first].onset,
    endBeat: endOf(score.measures[span.last]),
  } satisfies LessonStep;
}

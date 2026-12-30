import type { Hand, Score } from "@/lib/score/types";
import type { MeasureStats, PassSummary, Tendency } from "@/lib/practice/types";
import type { Advice, Lesson, LessonStep, NextAction, PieceProgress } from "./types";
import { barList, barName, barRange, capital, endOf, isPickup, measuresIn } from "./bars";
import { analyseBars, hasDottedNote } from "./analyse";
import { matchesStep, meetsGoal, sameMaterial, stepAfter } from "./progress";

export interface AdviceInput {
  summary: PassSummary;
  step: LessonStep;
  lesson: Lesson;
  /** Already updated with this pass. */
  progress: PieceProgress;
  score: Score;
}

/** Below these the numbers say more about chance than about the playing. */
const ENOUGH_NOTES = 6;
const ENOUGH_PER_HAND = 4;
/** Differences smaller than these are not worth a learner's attention, or not audible. */
const LEAN_MS = 20;
const HAND_GAP_MS = 35;
/** How much a wrong key weighs next to a missed note, as in PassSummary.accuracy. */
const WRONG_WEIGHT = 0.5;
const SLOWEST = 0.25;

type Finding = Pick<Advice, "headline" | "detail" | "actions">;

/** Says what happened in a pass, where, and what to do about it. */
export function advise(input: AdviceInput): Advice {
  const { summary, step } = input;
  const met = meetsGoal(step, summary);
  const passed = met && matchesStep(step, summary);
  const { headline, detail, actions } = diagnose(input, met, passed);
  return { passed, headline, detail, actions: tidy(actions), summary };
}

function diagnose(input: AdviceInput, met: boolean, passed: boolean): Finding {
  const { summary } = input;
  if (summary.mode === "listen") return heard(input, passed);
  if (nothingMatched(summary)) return nothingHeard(input);
  if (passed) return afterPassing(input);
  if (met) return afterEasierPractice(input);
  if (summary.accuracy < input.step.goal.accuracy) return wrongNotes(input);
  return looseTiming(input);
}

// Passes that need no fixing

function heard(input: AdviceInput, passed: boolean): Finding {
  const onward = passed ? advance(input) : backToStep(input);
  return {
    headline: "Listened through",
    detail: "Now try it yourself, or hear it once more if the hands went by too quickly.",
    actions: [onward, { type: "repeat" }],
  };
}

/** A stray hit or two happens by chance when the hands are in the wrong place. */
const nothingMatched = ({ expected, hit, wrong }: PassSummary) =>
  hit === 0 || (hit < expected * 0.15 && wrong >= expected / 2);

function nothingHeard({ summary, score }: AdviceInput): Finding {
  if (!summary.expected)
    return {
      headline: "Nothing to play here",
      detail: "There are no notes for this hand in these bars.",
      actions: [{ type: "repeat" }],
    };
  if (summary.wrong) {
    const { first } = measuresIn(score, summary.startBeat, summary.endBeat);
    return {
      headline: "No matching notes",
      detail: `Almost none of the keys matched. Check your starting position in ${barName(score, first)}, including the octave.`,
      actions: [{ type: "repeat" }, ...slower(summary)],
    };
  }
  return {
    headline: "No notes came through",
    detail:
      "None of the notes in this pass were played. If you did play, check that the piano is connected.",
    actions: [{ type: "repeat" }, ...slower(summary)],
  };
}

function afterPassing(input: AdviceInput): Finding {
  const { summary, step, progress, score } = input;
  const state = progress.steps[step.id];
  const remaining = step.goal.passes - (state?.passes ?? step.goal.passes);
  const more = !state?.passed && remaining > 0;
  const onward: NextAction = more ? { type: "repeat" } : advance(input);
  const next = more
    ? ` ${remaining === 1 ? "Once more" : `${remaining} more`} like that finishes this step.`
    : "";

  const rhythm = rhythmFault(input);
  const bad = troubleBar(input);
  if (bad && accuracyOf(bad) < 0.8) {
    const name = barName(score, bad.measure, range(input));
    const focus = focusOn(input, bad.measure);
    // A bar that mostly fell apart will trip up every later step, so it comes first.
    const actions = accuracyOf(bad) < 0.6 ? [...focus, onward] : [onward, ...focus];
    return {
      headline: `Good apart from ${name}`,
      detail: `${capital(slips(bad))} in ${name} and ${errorsIn(bad) === totalErrors(summary) ? "none" : "very few"} elsewhere.${rhythm ? ` ${rhythm.text}` : ""}${next}`,
      actions: [...actions, { type: "repeat" }],
    };
  }

  if (rhythm)
    return {
      headline: `${totalErrors(summary) ? "Passed" : "Right notes"}, ${rhythm.what}`,
      detail: `${rhythm.text}${next}`,
      actions: [
        onward,
        ...(rhythm.measure === undefined ? [] : focusOn(input, rhythm.measure)),
        { type: "repeat" },
      ],
    };

  const lag = summary.mode === "tempo" ? handGap(summary) : null;
  if (lag)
    return {
      headline: `Passed, ${lag.hand} hand slightly behind`,
      detail: `${gapText(lag)}${next}`,
      actions: [onward, { type: "one-hand", hands: lag.hand }, { type: "repeat" }],
    };

  const lean = summary.mode === "tempo" ? leaning(input) : null;
  if (lean)
    return {
      headline: `Passed, a little ${lean.early ? "early" : "late"}`,
      detail: `${lean.text}${next}`,
      actions: [onward, { type: "repeat" }],
    };

  const errors = totalErrors(summary);
  const notes = errors
    ? `${capital(count(errors, "slip"))} in ${count(summary.expected, "note")}`
    : `All ${summary.expected} notes were right`;
  const timed =
    summary.mode === "wait"
      ? `, ${summary.timing >= 0.85 ? "with an even rhythm" : "and the rhythm was mostly even"}`
      : errors
        ? `, with ${share(summary.timing)} of the rest on the beat`
        : `, and ${share(summary.timing)} of them were on the beat`;
  const end = onward.type === "finished" ? " That was the last step of the lesson." : "";
  return {
    headline: errors || summary.timing < 0.85 ? "Passed" : "Clean pass",
    detail: `${notes}${timed}.${next}${end}`,
    actions: [onward, { type: "repeat" }],
  };
}

/** The goal was met, but on fewer bars, one hand, another mode or below the step's speed. */
function afterEasierPractice(input: AdviceInput): Finding {
  const { summary, step, score } = input;
  const rhythm = rhythmFault(input);
  if (rhythm)
    return {
      headline: `${totalErrors(summary) ? "Mostly right" : "Right notes"}, ${rhythm.what}`,
      detail: `${rhythm.text} Then go back to the full step.`,
      actions: [{ type: "repeat" }, backToStep(input)],
    };
  if (sameMaterial(step, summary)) {
    const speed = Math.min(step.speed, round5(summary.speed + 0.1));
    return {
      headline: `Clean at ${percent(summary.speed)}`,
      detail: `The step asks for ${step.speed === 1 ? "full speed" : percent(step.speed)}, so bring the speed up${speed < step.speed ? " a little at a time" : ""}.`,
      actions: [{ type: "faster", speed }, { type: "repeat" }],
    };
  }
  const { first, last } = range(input);
  const what =
    summary.hands === step.hands
      ? capital(barRange(score, first, last))
      : summary.hands === "both"
        ? "Both hands"
        : `The ${summary.hands} hand`;
  const plural = summary.hands === step.hands ? first !== last : summary.hands === "both";
  return {
    headline: "That part is ready",
    detail: `${what} ${plural ? "are" : "is"} secure now. Go back to the full step and put it in place.`,
    actions: [backToStep(input), { type: "repeat" }],
  };
}

// Passes that fell short

function wrongNotes(input: AdviceInput): Finding {
  const { summary, step, score } = input;
  if (summary.expected < ENOUGH_NOTES)
    return {
      headline: "Not quite yet",
      detail: "A few notes went wrong. Take it again without hurrying.",
      actions: [{ type: "repeat" }, ...slower(summary)],
    };

  const lost = lostTheBeat(input);
  if (lost) return lost;

  const errors = totalErrors(summary);
  const bad = troubleBar(input);
  if (bad) {
    const name = barName(score, bad.measure, range(input));
    const bars = focusOn(input, bad.measure);
    return {
      headline: `The trouble is in ${name}`,
      detail:
        errorsIn(bad) === errors
          ? `All ${errors} slips were there. The other bars were clean.`
          : `${capital(slips(bad))} there, out of ${errors} in total. The other bars were fine.`,
      actions: [...bars, ...slower(summary), { type: "repeat" }],
    };
  }

  const weak = weakerHand(summary);
  if (weak) {
    const { expected, hit } = summary.byHand[weak];
    return {
      headline: `The ${weak} hand needs work`,
      detail: `It missed ${expected - hit} of its ${count(expected, "note")}, while the other hand was mostly right. Practise it alone, then put them back together.`,
      actions: [{ type: "one-hand", hands: weak }, ...slower(summary), { type: "repeat" }],
    };
  }

  const alone = oneHand(input);
  const worst = worstBars(summary);
  const where = worst.length ? `, most of them in ${namesOf(input, worst)}` : "";
  const what =
    summary.mode === "wait"
      ? `${capital(count(summary.wrong, "wrong key"))}${where}.`
      : `${errors} of ${count(summary.expected, "note")} went wrong${where}.`;

  if (summary.accuracy < 0.7) {
    const easier = [...slower(summary), ...alone];
    return {
      headline: "Too much at once",
      detail: `${what} ${easier[0]?.type === "one-hand" ? "Take one hand at a time first." : easier.length ? "Slow down until the notes feel easy to find." : "Play a few notes at a time until they feel familiar."}`,
      actions: [...easier, { type: "repeat" }],
    };
  }
  const focus = worst.length === 1 ? focusOn(input, worst[0].measure) : [];
  const close = step.goal.accuracy - summary.accuracy < 0.06;
  return {
    headline: close ? "Nearly there" : "Some wrong notes",
    detail: what,
    actions:
      close || summary.mode === "wait"
        ? [...focus, { type: "repeat" }, ...alone, ...slower(summary)]
        : [...focus, ...slower(summary), { type: "repeat" }, ...alone],
  };
}

/** Playing that was fine until the learner stopped, or drifted so far that nothing lined up. */
function lostTheBeat(input: AdviceInput): Finding | null {
  const { summary, score } = input;
  if (summary.mode !== "tempo") return null;
  const bars = summary.measures.filter((bar) => bar.expected);
  const wentWell = (before: readonly MeasureStats[]) =>
    before.length > 0 && before.every((bar) => accuracyOf(bar) >= 0.75);
  const actionsAt = (bar: MeasureStats): NextAction[] => [
    ...slower(summary),
    ...focusOn(input, bar.measure),
    { type: "repeat" },
  ];

  const lastPlayed = bars.findLastIndex((bar) => bar.hit || bar.wrong);
  if (lastPlayed >= 0 && lastPlayed < bars.length - 1) {
    const cutShort = bars[lastPlayed].hit < bars[lastPlayed].expected;
    const at = cutShort ? lastPlayed : lastPlayed + 1;
    if (wentWell(bars.slice(0, at)))
      return {
        headline: `You stopped in ${barName(score, bars[at].measure, range(input))}`,
        detail:
          "The bars before it went well. Next time, leave a wrong note behind and come back in on the next beat.",
        actions: actionsAt(bars[at]),
      };
  }

  if (summary.tendency !== "rushing" && summary.tendency !== "dragging") return null;
  const from = bars.findIndex((bar) => accuracyOf(bar) < 0.5);
  if (from < 1 || !wentWell(bars.slice(0, from))) return null;
  const after = bars.slice(from);
  if (after.length < 2 || after.some((bar) => accuracyOf(bar) >= 0.6)) return null;
  const ahead = summary.tendency === "rushing";
  return {
    headline: ahead ? "You ran ahead of the beat" : "You fell behind the beat",
    detail: `You were with it until ${barName(score, after[0].measure, range(input))}, and after that the notes no longer lined up. ${ahead ? "Listen for the click in every bar" : "Take it at a speed you can keep to the end"}.`,
    actions: actionsAt(after[0]),
  };
}

function looseTiming(input: AdviceInput): Finding {
  const { summary, score } = input;
  const general: Finding = {
    headline: "Right notes, loose timing",
    detail: `The notes are there. ${capital(share(summary.timing))} of them landed on the beat, so listen for the click as you play.`,
    actions: [...slower(summary), { type: "repeat" }],
  };
  if (summary.hit < ENOUGH_NOTES)
    return {
      ...general,
      detail:
        "The notes are there, but not yet on the beat. Listen to the count-in before you start.",
      actions: [{ type: "repeat" }, ...slower(summary)],
    };

  const lag = handGap(summary);
  if (lag)
    return {
      headline: `The ${lag.hand} hand is behind`,
      detail: `${gapText(lag)} Get it comfortable alone, then add the other hand.`,
      actions: [{ type: "one-hand", hands: lag.hand }, ...slower(summary), { type: "repeat" }],
    };

  const bar = looseBar(input);
  if (bar) {
    const name = barName(score, bar.measure, range(input));
    return {
      headline: `The beat slips in ${name}`,
      detail: `Only ${bar.onTime} of ${count(bar.hit, "note")} landed on the beat there. The other bars are steady.`,
      actions: [...focusOn(input, bar.measure), ...slower(summary), { type: "repeat" }],
    };
  }

  const lean = leaning(input);
  if (lean?.early) {
    const far = summary.timing < input.step.goal.timing * 0.6;
    const again: NextAction[] = [{ type: "repeat" }];
    return {
      headline: "Right notes, rushing",
      detail: `${lean.text} Wait for each beat before you play.`,
      actions: far ? [...slower(summary), ...again] : [...again, ...slower(summary)],
    };
  }
  if (lean)
    return {
      headline: "Right notes, a little late",
      detail: `${lean.text} A slower speed gives you time to prepare the next note.`,
      actions: [...slower(summary), { type: "repeat" }],
    };
  if (summary.tendency === "uneven")
    return {
      headline: "Right notes, uneven beat",
      detail: `Some notes came early and others late, typically by ${ms(summary.spreadMs)}. Count aloud at a slower speed to even it out.`,
      actions: [...slower(summary), { type: "repeat" }],
    };
  return general;
}

// Reading the numbers

const range = ({ score, summary }: AdviceInput) =>
  measuresIn(score, summary.startBeat, summary.endBeat);

/** A neighbour struck instead of the note is reported as one missed and one wrong: one slip. */
const errorsIn = (bar: MeasureStats) => Math.max(bar.missed, bar.wrong);
const totalErrors = ({ measures }: PassSummary) =>
  measures.reduce((sum, bar) => sum + errorsIn(bar), 0);
const accuracyOf = (bar: MeasureStats) => {
  const total = bar.expected + bar.wrong * WRONG_WEIGHT;
  return total ? bar.hit / total : 1;
};

/** The one bar that holds most of the mistakes, when the others are good enough. */
function troubleBar({ summary, step }: AdviceInput): MeasureStats | null {
  const errors = totalErrors(summary);
  if (summary.measures.length < 2 || summary.expected < ENOUGH_NOTES) return null;
  const worst = summary.measures.reduce((a, b) => (errorsIn(b) > errorsIn(a) ? b : a));
  if (errorsIn(worst) < 2 || errorsIn(worst) < errors / 2) return null;
  const others = summary.measures.filter((bar) => bar !== worst);
  const expected = others.reduce((sum, bar) => sum + bar.expected + bar.wrong * WRONG_WEIGHT, 0);
  const hit = others.reduce((sum, bar) => sum + bar.hit, 0);
  return expected > 0 && hit / expected >= step.goal.accuracy ? worst : null;
}

/** Up to two bars that together hold most of the mistakes. Empty when they are spread out. */
function worstBars(summary: PassSummary): MeasureStats[] {
  const errors = totalErrors(summary);
  const sorted = summary.measures.filter((bar) => errorsIn(bar) >= 2);
  sorted.sort((a, b) => errorsIn(b) - errorsIn(a) || a.measure - b.measure);
  if (summary.measures.length < 3) return [];
  for (const size of [1, 2]) {
    const worst = sorted.slice(0, size);
    if (worst.length === size && worst.reduce((sum, bar) => sum + errorsIn(bar), 0) >= errors * 0.6)
      return worst.sort((a, b) => a.measure - b.measure);
  }
  return [];
}

/** The one bar off the beat, when the others together would have met the goal. */
function looseBar({ summary, step }: AdviceInput): MeasureStats | null {
  const judged = summary.measures.filter((bar) => bar.hit >= 3);
  if (judged.length < 3) return null;
  const worst = judged.reduce((a, b) => (b.onTime / b.hit < a.onTime / a.hit ? b : a));
  const others = summary.measures.filter((bar) => bar !== worst);
  const hit = others.reduce((sum, bar) => sum + bar.hit, 0);
  const onTime = others.reduce((sum, bar) => sum + bar.onTime, 0);
  return worst.onTime / worst.hit < 0.4 && onTime / hit >= Math.max(0.7, step.goal.timing)
    ? worst
    : null;
}

function weakerHand({ hands, byHand }: PassSummary): Hand | null {
  const { left, right } = byHand;
  if (hands !== "both" || Math.min(left.expected, right.expected) < ENOUGH_PER_HAND) return null;
  const rates = { left: left.hit / left.expected, right: right.hit / right.expected };
  const weak: Hand = rates.left < rates.right ? "left" : "right";
  const strong: Hand = weak === "left" ? "right" : "left";
  return rates[strong] >= 0.85 && rates[strong] - rates[weak] >= 0.15 ? weak : null;
}

function handGap({ hands, byHand, spreadMs }: PassSummary): { hand: Hand; ms: number } | null {
  const { left, right } = byHand;
  if (hands !== "both" || left.meanDeltaMs === null || right.meanDeltaMs === null) return null;
  if (Math.min(left.hit, right.hit) < ENOUGH_PER_HAND) return null;
  const gap = left.meanDeltaMs - right.meanDeltaMs;
  // When everything is scattered, a gap between the averages is chance.
  return Math.abs(gap) >= Math.max(HAND_GAP_MS, spreadMs * 0.9)
    ? { hand: gap > 0 ? "left" : "right", ms: Math.abs(gap) }
    : null;
}

const gapText = ({ hand, ms: gap }: { hand: Hand; ms: number }) =>
  `The ${hand} hand landed ${ms(gap)} after the ${hand === "left" ? "right" : "left"} on average.`;

/** Consistently ahead of or behind the beat, or sliding away from it, and where it shows most. */
function leaning(input: AdviceInput): { early: boolean; text: string } | null {
  const { summary, score } = input;
  if (summary.tendency !== "rushing" && summary.tendency !== "dragging") return null;
  const early = summary.tendency === "rushing";
  const size = (delta: number | null) => (delta ?? 0) * (early ? -1 : 1);
  const bars = summary.measures.filter((bar) => bar.hit >= 2);
  if (summary.hit < ENOUGH_NOTES || !bars.length) return null;

  const mean = size(summary.meanDeltaMs);
  const [first, last] = [bars[0], bars.at(-1)!];
  const end = size(last.meanDeltaMs);
  if (bars.length > 1 && end >= 2 * LEAN_MS && size(first.meanDeltaMs) <= end / 3)
    return {
      early,
      text: `You ${early ? "sped up" : "slowed down"} as you went and were ${ms(end)} ${early ? "early" : "late"} by ${barName(score, last.measure, range(input))}.`,
    };

  if (mean < LEAN_MS) return null;
  const most = bars.reduce((a, b) => (size(b.meanDeltaMs) > size(a.meanDeltaMs) ? b : a));
  const stands = bars.length > 1 && size(most.meanDeltaMs) >= mean + 15;
  const where = stands ? `, most in ${barName(score, most.measure, range(input))}` : "";
  return { early, text: `You were ${ms(mean)} ${early ? "early" : "late"} on average${where}.` };
}

/**
 * What was wrong with the rhythm while the app waited. The learner sets the pace there, so this is
 * about even playing and note lengths in proportion, never about a beat.
 */
function rhythmFault(input: AdviceInput): { what: string; text: string; measure?: number } | null {
  const { summary, score } = input;
  if (summary.mode !== "wait" || summary.hit < ENOUGH_NOTES) return null;
  const pace = paceChange(summary);
  if (pace === "rushing")
    return {
      what: "speeding up",
      text: "You sped up as you went, so start at a pace you can keep.",
    };
  if (pace === "dragging")
    return {
      what: "slowing down",
      text: "You slowed down as you went, so start slower and hold that pace.",
    };

  const bar = unevenBar(input);
  if (bar) {
    const { measure } = bar;
    const name = barName(score, measure, range(input));
    const lean = bar.meanDeltaMs ?? 0;
    const dotted = hasDottedNote(analyseBars(score)[measure], summary.hands);
    const fault = { what: "uneven rhythm", measure };
    if (lean <= -LEAN_MS)
      return {
        ...fault,
        text: `${bar.hit - bar.onTime === 1 ? "A note" : "Notes"} came too soon in ${name}, so hold ${dotted ? "the dotted note" : "each one"} for its full length.`,
      };
    if (dotted)
      return { ...fault, text: `The rhythm slipped in ${name}, so count the dotted note in full.` };
    if (lean >= LEAN_MS)
      return {
        what: "with a pause",
        measure,
        text: `You paused in ${name}, so look ahead before you reach it.`,
      };
    return { ...fault, text: `The rhythm slipped in ${name}, so count that bar aloud.` };
  }

  if (summary.tendency !== "uneven" && summary.timing >= 0.7) return null;
  const amount =
    summary.timing >= 0.85
      ? "The note lengths were a little uneven"
      : summary.timing < 0.3
        ? "Most note lengths were uneven"
        : `Only ${share(summary.timing)} of the notes kept an even rhythm`;
  return { what: "uneven rhythm", text: `${amount}, so count aloud as you play.` };
}

/**
 * The expected pace follows the learner with a delay, so someone who keeps speeding up is a little
 * early on nearly every note, even when the change is too gentle for the engine's own verdict.
 */
function paceChange({ tendency, meanDeltaMs, spreadMs }: PassSummary): Tendency {
  const lean = Math.abs(meanDeltaMs);
  if (tendency !== "steady" || lean < 1.5 * LEAN_MS || lean < spreadMs * 0.9) return tendency;
  return meanDeltaMs < 0 ? "rushing" : "dragging";
}

/** The one bar where the rhythm broke, when it held in the others. */
function unevenBar({ summary: { measures, hands }, score }: AdviceInput): MeasureStats | null {
  const played = measures.filter((bar) => bar.hit);
  if (played.length < 2) return null;
  const off = (bar: MeasureStats) => bar.hit - bar.onTime;
  const worst = played.reduce((a, b) => (off(b) / b.hit > off(a) / a.hit ? b : a));
  const others = played.filter((bar) => bar !== worst);
  const hit = others.reduce((sum, bar) => sum + bar.hit, 0);
  const onTime = others.reduce((sum, bar) => sum + bar.onTime, 0);
  if (onTime / hit < 0.8) return null;
  if (off(worst) >= 2 && off(worst) / worst.hit >= 0.3) return worst;
  // A dotted note cut short makes a single note early, and is still the thing to fix.
  const cutShort =
    off(worst) >= 1 &&
    onTime / hit >= 0.95 &&
    (worst.meanDeltaMs ?? 0) <= -LEAN_MS &&
    hasDottedNote(analyseBars(score)[worst.measure], hands);
  return cutShort ? worst : null;
}

// Actions

function advance({ lesson, progress, step }: AdviceInput): NextAction {
  const next = stepAfter(lesson, progress, step);
  return next && next.id !== step.id
    ? { type: "next-step", stepId: next.id }
    : { type: "finished" };
}

/** Restores the bars, hands, mode and speed the step asks for. */
const backToStep = ({ step }: AdviceInput): NextAction => ({ type: "next-step", stepId: step.id });

/** While the app waits the learner sets the pace, so there is nothing to slow down. */
function slower({ speed, mode }: PassSummary): NextAction[] {
  if (mode === "wait") return [];
  const target = Math.max(SLOWEST, Math.min(round5(speed * 0.8), round5(speed - 0.05)));
  return target < speed - 0.01 ? [{ type: "slower", speed: target }] : [];
}

/** The hand to take alone: the one that missed more, or else the one the lesson starts with. */
function oneHand({ summary, step, lesson }: AdviceInput): NextAction[] {
  const { left, right } = summary.byHand;
  if (summary.hands !== "both" || !left.expected || !right.expected) return [];
  const difference = left.hit / left.expected - right.hit / right.expected;
  const first = lesson.steps.find(
    ({ kind, sectionId }) => kind === "hand" && sectionId === step.sectionId,
  );
  const hands: Hand = difference
    ? difference < 0
      ? "left"
      : "right"
    : first?.hands === "left"
      ? "left"
      : "right";
  return [{ type: "one-hand", hands }];
}

/** The bar and the one leading into it, unless that is most of what was practised already. */
function focusOn(input: AdviceInput, measure: number): NextAction[] {
  const { score } = input;
  const { first, last } = range(input);
  const fullBars = (from: number, to: number) =>
    score.measures.slice(from, to + 1).filter((bar) => !isPickup(score, bar.index)).length;
  if (measure < first || measure > last || fullBars(first, last) <= 2) return [];
  const from = Math.max(first, measure - 1);
  const to = measure === first || fullBars(from, measure) < 1 ? measure + 1 : measure;
  return [
    {
      type: "focus-bars",
      startBeat: score.measures[from].onset,
      endBeat: endOf(score.measures[to]),
      label: capital(barRange(score, from, to)),
    },
  ];
}

function tidy(actions: readonly NextAction[]): NextAction[] {
  const seen = new Set<string>();
  const kept = actions.filter(({ type }) => !seen.has(type) && seen.add(type));
  return kept.length ? kept : [{ type: "repeat" }];
}

// Wording

const round5 = (speed: number) => Math.round(speed * 20) / 20;
const percent = (speed: number) => `${Math.round(speed * 100)}%`;
const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;
const slips = (bar: MeasureStats) => count(errorsIn(bar), "slip");

const ms = (value: number) => `about ${Math.round(Math.abs(value) / 10) * 10} ms`;

function share(value: number) {
  if (value >= 0.995) return "all";
  return `${Math.round(value * 100)}%`;
}

const namesOf = (input: AdviceInput, bars: readonly MeasureStats[]) =>
  barList(
    input.score,
    bars.map((bar) => bar.measure),
    range(input),
  );

import type { WrittenMeasure } from "./written";

export interface PlayedBar {
  /** Index of the written bar. */
  source: number;
  /** 1 the first time that bar is played. */
  pass: number;
}

export interface PlayOrder {
  bars: PlayedBar[];
  /** Set when the repeats or jumps could not be followed as written. */
  problem: string | null;
}

/** Follows repeats, endings and D.C./D.S. jumps to the order in which the bars are played. */
export function playOrder(measures: WrittenMeasure[]): PlayOrder {
  const signs = readSigns(measures);
  const cap = measures.length * 20 + 100;
  const sources: number[] = [];
  const taken = new Set<number>();
  let problem: string | null = null;
  let sectionStart = 0;
  let iteration = 1;
  /** Set after a D.C. or D.S.: what to look for, and whether repeats are played again. */
  let after: { fine: boolean; coda: boolean; repeats: boolean } | null = null;

  const enterSection = (start: number) => {
    sectionStart = start;
    iteration = after && !after.repeats ? lastPass(measures, start) : 1;
  };

  let at = 0;
  while (at < measures.length) {
    const bar = measures[at];
    if (bar.repeatStart && at !== sectionStart) enterSection(at);
    // If nothing is printed for the first pass, the ending that is there gets played.
    const skipped = bar.ending && !bar.ending.includes(iteration);
    if (skipped && (iteration > 1 || anyEndingFor(measures, at, 1))) {
      at = endOfEnding(measures, at) + 1;
      if (!measures[at]?.ending) enterSection(at);
      continue;
    }

    sources.push(at);
    if (sources.length > cap) return asWritten(measures);

    if (after?.fine && bar.fine) break;
    if (after?.coda && signs.toCoda === at && signs.coda !== null) {
      after.coda = false;
      at = signs.coda;
      enterSection(at);
      continue;
    }

    if (bar.repeatEnd !== null) {
      const playAgain = !after || after.repeats;
      if (playAgain && iteration < passesOf(measures, at)) {
        iteration += 1;
        at = sectionStart;
        continue;
      }
      if (!measures[at + 1]?.ending) enterSection(at + 1);
    } else if (bar.ending && !measures[at + 1]?.ending) enterSection(at + 1);

    const { jump } = bar;
    if (jump && !taken.has(at)) {
      taken.add(at);
      const target = jump.to === "start" ? 0 : signs.segnoFor(at, jump.target);
      if (target === null)
        problem = "The D.S. in this piece has no sign to go back to, so it is skipped.";
      else {
        after = {
          fine: jump.until !== "coda",
          coda: jump.until !== "fine",
          repeats: jump.withRepeats,
        };
        if (jump.until === "coda" && (signs.coda === null || signs.toCoda === null))
          problem =
            "The jump to the coda is not marked clearly in this piece, so check the order of the last bars.";
        at = target;
        enterSection(at);
        continue;
      }
    }
    at += 1;
  }
  return { bars: withPasses(sources), problem };
}

function asWritten(measures: WrittenMeasure[]): PlayOrder {
  return {
    bars: measures.map((_, source) => ({ source, pass: 1 })),
    problem: "The repeats in this piece could not be followed, so it is played once as written.",
  };
}

function withPasses(sources: number[]): PlayedBar[] {
  const counts = new Map<number, number>();
  return sources.map((source) => {
    const pass = (counts.get(source) ?? 0) + 1;
    counts.set(source, pass);
    return { source, pass };
  });
}

/** Last bar of the ending that contains `at`. */
function endOfEnding(measures: WrittenMeasure[], at: number): number {
  let end = at;
  while (measures[end + 1]?.ending && !measures[end + 1].endingStart) end += 1;
  return end;
}

/** All the endings printed next to each other around `at`. */
function endingGroup(measures: WrittenMeasure[], at: number): { from: number; to: number } {
  let from = at;
  let to = at;
  while (measures[from - 1]?.ending) from -= 1;
  while (measures[to + 1]?.ending) to += 1;
  return { from, to };
}

function groupPasses(measures: WrittenMeasure[], from: number, to: number): number {
  const group = measures.slice(from, to + 1);
  const highest = Math.max(...group.flatMap((bar) => bar.ending ?? []));
  // A lone "1." has its other half in the bars that follow, without a bracket of their own.
  const starts = group.filter((bar) => bar.endingStart).length;
  return starts > 1 ? highest : highest + 1;
}

function anyEndingFor(measures: WrittenMeasure[], at: number, iteration: number): boolean {
  const { from, to } = endingGroup(measures, at);
  return measures.slice(from, to + 1).some((bar) => bar.ending?.includes(iteration));
}

function passesOf(measures: WrittenMeasure[], at: number): number {
  const bar = measures[at];
  if (!bar.ending) return bar.repeatEnd ?? 1;
  const { from, to } = endingGroup(measures, at);
  return groupPasses(measures, from, to);
}

/** The pass that is played when a section comes back after a D.C. or D.S. without repeats. */
function lastPass(measures: WrittenMeasure[], start: number): number {
  for (let i = start; i < measures.length; i++) {
    if (i > start && measures[i].repeatStart) return 1;
    if (measures[i].ending) {
      const { from, to } = endingGroup(measures, i);
      return groupPasses(measures, from, to);
    }
    if (measures[i].repeatEnd !== null) return 1;
  }
  return 1;
}

function readSigns(measures: WrittenMeasure[]) {
  const indexes = (test: (bar: WrittenMeasure) => boolean) =>
    measures.flatMap((bar, i) => (test(bar) ? [i] : []));
  const segnos = indexes((bar) => bar.segno !== null);
  let toCoda: number | null = indexes((bar) => bar.toCoda !== null)[0] ?? null;
  // Next to the words "To Coda" the sign is where to leave, not where to arrive.
  const codas = indexes((bar) => bar.coda !== null && bar.toCoda === null);
  // Without the words, the first of two signs is where to leave.
  if (toCoda === null && codas.length > 1) {
    const [leave] = codas.splice(0, 1);
    toCoda = measures[leave].codaTick === 0 && leave > 0 ? leave - 1 : leave;
  }
  const coda = codas.filter((i) => toCoda === null || i > toCoda).at(-1) ?? null;
  return {
    toCoda,
    coda,
    segnoFor(jump: number, id: string): number | null {
      const named = id ? segnos.find((i) => measures[i].segno === id) : undefined;
      return named ?? segnos.filter((i) => i <= jump).at(-1) ?? null;
    },
  };
}

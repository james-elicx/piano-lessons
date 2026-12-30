import type { NoteResult } from "./types";

/**
 * The results on screen. When a loop starts over they stay, so there is time to look at them, until
 * the learner plays again. Notes that merely go by unplayed do not count as playing.
 */
export class ShownResults {
  results: readonly NoteResult[] = [];
  /** The pass they are from. Null until there is one. */
  private pass: number | null = null;
  /** Missed in a later pass, before anything was played in it. */
  private waiting: NoteResult[] = [];

  clear() {
    this.results = [];
    this.pass = null;
    this.waiting = [];
  }

  /** Whether what is on screen belongs to this pass, or there is nothing yet. */
  shows(pass: number) {
    return this.pass === null || this.pass === pass;
  }

  /** "new" when this one starts a clean sheet, "same" when it adds to it, null when it stays hidden. */
  add(result: NoteResult): "new" | "same" | null {
    this.pass ??= result.pass;
    if (result.pass === this.pass) {
      this.results = [...this.results, result];
      return "same";
    }
    // The end of a pass the learner has left behind by starting the next one early.
    if (result.pass < this.pass) return null;
    this.waiting = [...this.waiting.filter(({ pass }) => pass === result.pass), result];
    if (result.judgement === "missed") return null;
    this.pass = result.pass;
    this.results = this.waiting;
    this.waiting = [];
    return "new";
  }
}

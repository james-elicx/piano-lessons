import type { Engraver } from "./engrave";
import type { EngravedSheet, EngraveRequest } from "./engraving";

/**
 * What to leave out, step by step, when a score crashes Verovio. Version 6.5 damages its own memory
 * on some rolled chords and chord names; both are ornaments a lesson can do without.
 */
const SIMPLER: ((musicxml: string) => string)[] = [
  (musicxml) => musicxml,
  // Often the damage was done by the score before this one.
  (musicxml) => musicxml,
  (musicxml) => musicxml.replace(/<arpeggiate\b[^>]*(?:\/>|>\s*<\/arpeggiate>)/g, ""),
  (musicxml) => musicxml.replace(/<harmony\b[\s\S]*?<\/harmony>/g, ""),
];

/** An engraver that survives crashes: each gets a fresh one and a simpler version of the score. */
export class SteadyEngraver {
  private engraver: Promise<Engraver> | null = null;
  private current = { original: "", simplified: "", step: 0 };

  constructor(private readonly load: () => Promise<Engraver>) {}

  /** Resolves once the engraver itself is there. */
  async ready(): Promise<void> {
    await this.fresh();
  }

  async engrave(request: EngraveRequest): Promise<EngravedSheet> {
    // Kept between calls, so a new window size does not run into the same crash again.
    if (this.current.original !== request.musicxml)
      this.current = { original: request.musicxml, simplified: request.musicxml, step: 0 };
    const { current } = this;
    for (;;) {
      const engraver = await this.fresh();
      try {
        return engraver.engrave({ ...request, musicxml: current.simplified });
      } catch (error) {
        // A crashed module is not usable any more.
        this.engraver = null;
        if (++current.step >= SIMPLER.length) throw error;
        current.simplified = SIMPLER[current.step](current.simplified);
      }
    }
  }

  private fresh(): Promise<Engraver> {
    this.engraver ??= this.load().catch((error: unknown) => {
      this.engraver = null;
      throw error;
    });
    return this.engraver;
  }
}

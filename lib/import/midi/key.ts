export interface Key {
  /** -7 to 7. */
  fifths: number;
  minor: boolean;
}

export interface Pitch {
  step: string;
  alter: number;
  octave: number;
  midi: number;
}

const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

/** How much each pitch class is heard, given notes with a length. */
export function pitchWeights(notes: readonly { midi: number; length: number }[]): number[] {
  const weights = Array.from({ length: 12 }, () => 0);
  for (const { midi, length } of notes) weights[midi % 12] += Math.min(length, 4) + 0.25;
  return weights;
}

/** Krumhansl-Schmuckler key finding. */
export function findKey(weights: number[]): Key {
  let best: Key & { score: number } = { fifths: 0, minor: false, score: -Infinity };
  for (let tonic = 0; tonic < 12; tonic++)
    for (const minor of [false, true]) {
      const profile = minor ? MINOR : MAJOR;
      const score = correlation(
        weights,
        weights.map((_, pitch) => profile[(pitch - tonic + 12) % 12]),
      );
      const relativeMajor = minor ? tonic + 3 : tonic;
      const fifths = ((((relativeMajor * 7) % 12) + 5) % 12) - 5;
      if (score > best.score) best = { fifths, minor, score };
    }
  return { fifths: best.fifths, minor: best.minor };
}

function correlation(a: number[], b: number[]) {
  const mean = (values: number[]) => values.reduce((x, y) => x + y, 0) / values.length;
  const [ma, mb] = [mean(a), mean(b)];
  let top = 0;
  let sa = 0;
  let sb = 0;
  for (let i = 0; i < a.length; i++) {
    top += (a[i] - ma) * (b[i] - mb);
    sa += (a[i] - ma) ** 2;
    sb += (b[i] - mb) ** 2;
  }
  return top / Math.sqrt(sa * sb || 1);
}

/** Share of the music that needs an accidental in this key signature. */
export function outsideShare(weights: number[], fifths: number): number {
  let outside = 0;
  let total = 0;
  weights.forEach((weight, pitch) => {
    total += weight;
    if (!inSignature(pitch, fifths)) outside += weight;
  });
  return outside / (total || 1);
}

/** Position on the line of fifths (C = 0, G = 1, F = -1) nearest above `from`. */
const fifthsFrom = (pitchClass: number, from: number) => {
  const position = (pitchClass * 7) % 12;
  return position + 12 * Math.ceil((from - position) / 12);
};

const inSignature = (midi: number, fifths: number) =>
  fifthsFrom(midi % 12, fifths - 1) <= fifths + 5;

const LETTERS = "FCGDAEB";
const NATURAL: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function pitchAt(midi: number, position: number): Pitch {
  const index = position + 1;
  const step = LETTERS[((index % 7) + 7) % 7];
  const alter = Math.floor(index / 7);
  return { step, alter, octave: Math.floor((midi - alter - NATURAL[step]) / 12) - 1, midi };
}

/**
 * Spells one note. `next` is the following note of the same line. `sure` means that the melody
 * decided the spelling, not habit.
 */
export function spell(
  midi: number,
  fifths: number,
  next?: number,
): { pitch: Pitch; sure: boolean } {
  // In C this window runs from E flat to G sharp, the usual chromatic notes of a key.
  const usual = fifthsFrom(midi % 12, fifths - 3);
  if (next !== undefined && !inSignature(midi, fifths) && inSignature(next, fifths)) {
    if (next === midi + 1) {
      const target = fifthsFrom(next % 12, fifths - 1);
      return { pitch: pitchAt(midi, leadingTone(target)), sure: true };
    }
    if (next === midi - 1 && usual === fifths + 8)
      return { pitch: pitchAt(midi, usual - 12), sure: true };
  }
  return { pitch: pitchAt(midi, usual), sure: false };
}

/** The note a semitone below, written on the letter below: D sharp before E. */
const leadingTone = (target: number) => target + 5;

export function parsePitch(name: string): Pitch {
  const match = /^([A-G])(##|#|bb|b|)(-?\d)$/.exec(name);
  if (!match) throw new Error(`Not a pitch: ${name}`);
  const [, step, sign, octave] = match;
  const alter = sign.startsWith("#") ? sign.length : -sign.length;
  return { step, alter, octave: +octave, midi: (+octave + 1) * 12 + NATURAL[step] + alter };
}

/** Accidental the key signature already gives this letter. */
export function signatureAlter(step: string, fifths: number): number {
  const index = LETTERS.indexOf(step);
  if (fifths > 0) return index < fifths ? 1 : 0;
  return 6 - index < -fifths ? -1 : 0;
}

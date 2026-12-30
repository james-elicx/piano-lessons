/** Reads meaning out of the words printed above the staff. */

const TEMPO_WORDS: [RegExp, number][] = [
  [/\bprestissimo\b/i, 200],
  [/\bpresto\b/i, 176],
  [/\bvivacissimo\b/i, 172],
  [/\bvivace\b/i, 160],
  [/\ballegro (?:moderato|ma non (?:troppo|tanto))\b/i, 116],
  [/\b(?:tempo di )?(?:valse|waltz|walzer)\b/i, 150],
  [/\b(?:tempo di )?(?:marcia|march)\b/i, 112],
  [/\ballegretto\b/i, 112],
  [/\ballegro\b/i, 132],
  [/\bandantino\b/i, 84],
  [/\bandante\b/i, 76],
  [/\bmoderato\b/i, 104],
  [/\badagietto\b/i, 72],
  [/\badagio\b/i, 66],
  [/\blarghissimo\b/i, 40],
  [/\blarghetto\b/i, 63],
  [/\blargo\b/i, 50],
  [/\blento\b|\blent\b/i, 54],
  [/\bgrave\b/i, 42],
  [/\b(?:lively|fast|schnell|lebhaft|vif)\b/i, 138],
  [/\b(?:moderately|mäßig|mässig|modéré)\b/i, 100],
  [/\b(?:slow(?! down)|slowly|langsam)\b/i, 63],
];

/** Beats per minute suggested by a tempo word, or null. */
export function tempoFromWords(text: string): number | null {
  return TEMPO_WORDS.find(([pattern]) => pattern.test(text))?.[1] ?? null;
}

export interface JumpWords {
  daCapo: boolean;
  dalSegno: boolean;
  toCoda: boolean;
  fine: boolean;
  /** What the jump runs to, when the words say so. */
  until: "fine" | "coda" | null;
  withRepeats: boolean;
}

export function jumpFromWords(text: string): JumpWords {
  const daCapo = /\bD\.\s*C\b|\bDC\b|\bda\s+capo\b/i.test(text);
  const dalSegno = /\bD\.\s*S\b|\bDS\b|\bda?l\s+segno\b/i.test(text);
  const jump = daCapo || dalSegno;
  return {
    daCapo,
    dalSegno,
    toCoda: !jump && /\bto\s+coda\b|\b(?:da|al)\s+coda\b/i.test(text),
    fine: !jump && /^\W*fine\W*$/i.test(text),
    until: !jump
      ? null
      : /\bcoda\b/i.test(text)
        ? "coda"
        : /\bal\s+fine\b/i.test(text)
          ? "fine"
          : null,
    withRepeats: jump && /\b(?:with|con)\s+rep/i.test(text),
  };
}

const HAND_WORDS = {
  right:
    /\bright\b|\br\.?\s?h\b|\bmain droite\b|\bm\.?\s?d\b|\brechte\b|\b(?:mano )?destra\b|\btreble\b/i,
  left: /\bleft\b|\bl\.?\s?h\b|\bmain gauche\b|\bm\.?\s?[gs]\b|\blinke\b|\b(?:mano )?sinistra\b|\bbass clef\b/i,
};

export function handFromName(name: string): "left" | "right" | null {
  if (HAND_WORDS.right.test(name)) return "right";
  return HAND_WORDS.left.test(name) ? "left" : null;
}

export const isPianoName = (name: string) =>
  /piano|\bpno\b|\bpf\b|klavier|keyboard|\bkeys\b|\bkbd\b|clavier|clavinova|harpsichord|cembalo|clavecin|celesta|\borgan\b|\borgel\b|\borgue\b|钢琴|ピアノ/i.test(
    name,
  );

/** Names that say nothing about the instrument, such as "Part 1" or "MusicXML Part". */
export const isGenericName = (name: string) =>
  /^(?:musicxml\s*)?(?:(?:part|staff|track|instrument|untitled|p|treble|bass)?[\s_-]*\d*)$/i.test(
    name.trim(),
  );

export const barCount = (bars: number) => `${bars} ${bars === 1 ? "bar" : "bars"}`;

/** Length at full speed, as on a record sleeve: 3:05. */
export function clock(seconds: number): string {
  const whole = Math.max(1, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** What says how it was arranged. The level and the duration on the card say more. */
const REMARKS =
  /\s*[([](?:very |super )?(?:easy|simple|simplified|opening|introduction|first part|full)(?: (?:arrangement|piano|version|piano version))*[)\]]|\s+-\s+(?:simple|easy) arrangement|\s+(?:for )?(?:easy |solo )?piano(?: solo| version)?$|\s+-\s+BreezePiano$/gi;

/** A title short enough for a card. The whole one is in its tooltip. */
export const shortTitle = (title: string) =>
  title.replace(REMARKS, "").replace(/''/g, '"').trim() || title;

/** "Ludwig van Beethoven" becomes "L. van Beethoven". Anything but a plain long name stays as it is. */
export function shortName(name: string): string {
  const words = name.trim().split(/\s+/);
  // "Johann Strauss Sr." is not a Mr. Sr.
  if (/^[JS]r\.?$/.test(words.at(-1)!))
    return `${shortName(words.slice(0, -1).join(" "))} ${words.at(-1)}`;
  if (name.length <= 16 || words.length > 4 || !words.every((word) => /^[\p{L}.'’-]+$/u.test(word)))
    return name;
  return words
    .map((word, i) =>
      i < words.length - 1 && /^\p{Lu}\p{Ll}/u.test(word) ? `${word.charAt(0)}.` : word,
    )
    .join(" ");
}

/** Never rounds a started lesson down to nothing or an unfinished one up to 100. */
export function percent(progress: number): string {
  if (progress <= 0 || progress >= 1) return progress <= 0 ? "0%" : "100%";
  return `${Math.min(99, Math.max(1, Math.round(progress * 100)))}%`;
}

/** PDMX writes genres in small letters. */
export const genreName = (genre: string) =>
  (genre.charAt(0).toUpperCase() + genre.slice(1)).replace(/^R&b/, "R&B");

/** 948, 14K, 1.7M. */
export const compact = (count: number) =>
  new Intl.NumberFormat("en", { notation: "compact", maximumSignificantDigits: 2 }).format(count);

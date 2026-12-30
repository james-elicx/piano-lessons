/** What cp1252 puts where latin1 has control characters. */
const CP1252 = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ";

/** PDMX holds UTF-8 text that was once read as latin1 or cp1252: "FrÃ©dÃ©ric" is "Frédéric". */
export function repair(text: string | null | undefined): string {
  if (!text) return "";
  const bytes: number[] = [];
  for (const char of text) {
    const code = char.codePointAt(0)!;
    const high = CP1252.indexOf(char);
    if (code < 256) bytes.push(code);
    else if (high >= 0) bytes.push(0x80 + high);
    else return text;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes));
  } catch {
    // It was right already.
    return text;
  }
}

const tidy = (text: string) =>
  text
    .replace(/[\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Everything here is for piano, so a title need not say so. */
export const titleOf = (title: string) =>
  tidy(title)
    .replace(/\s*(?:[([]\s*piano(?: solo)?(?: version)?\s*[)\]]|[-–:]\s*piano(?: solo)?)$/i, "")
    .replace(/^["“](.*)["”]$/, "$1");

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "Clocks – Coldplay" is "Clocks": the composer has a line of their own. */
export function withoutComposer(title: string, composer: string, old: boolean): string {
  const surname = composer.split(" ").at(-1)!;
  // "Beethoven Symphony No. 5" can lose the name, but "Beethoven Virus" cannot.
  const names = (surname.length > 3 ? [composer, surname] : [composer]).filter(Boolean);
  if (!names.length || composer === "Traditional") return title;
  const name = `(?:${names.map(literal).join("|")}|[A-Z][\\p{L}.]*\\.? ${literal(surname)})`;
  const separator = "\\s*(?:[:,–—-]|\\s[-–—])\\s*";
  const start = new RegExp(
    `^${name}(?:'s)?(?:${separator}${old ? "|\\s+(?=[\\p{Lu}\\d])" : ""})`,
    "u",
  );
  const end = new RegExp(
    `(?:\\s+[-–—]\\s*|\\s*,\\s*|\\s+by\\s+)${name}$|\\s*[([](?:by )?${name}[)\\]]`,
    "iu",
  );
  const shorter = tidy(title.replace(start, "").replace(end, ""));
  return shorter.length > 2 ? shorter : title;
}

/**
 * MuseScore's artist, which is spelled the same way everywhere, or else the first line of what the
 * uploader wrote. "Misc Cartoons" and the like are its names for not knowing.
 */
export function composerOf(artist: string, written: string): string {
  const name = tidy(artist);
  if (/^misc traditional$/i.test(name)) return "Traditional";
  if (
    name &&
    !/^(misc\b.*|n\/?a|-+|unknown|various artists|original composition|idk|dunno)$/i.test(name)
  )
    return name;
  const line = tidy(written.split(/[\r\n]/)[0])
    .replace(/^(composed |written |music |original )?by:?\s+/i, "")
    .replace(/\s*\([\d\s–-]+\)$/, "");
  const useful =
    line.length <= 40 && !/https?:|^arr|transcri|^(composer|unknown|n\/?a|misc.*)$/i.test(line);
  return useful ? line : "";
}

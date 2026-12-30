import { fullNameOf } from "../catalogue/composers.ts";

/** Composers the sites give by surname who are too recent for the list of old ones. */
const RECENT: Record<string, string> = {
  Clarke: "Jeremiah Clarke",
  Dukas: "Paul Dukas",
  Dykes: "John Bacchus Dykes",
  Elgar: "Edward Elgar",
  Elvey: "George Elvey",
  Fling: "Andrew Fling",
  Ivanovici: "Iosif Ivanovici",
  Kabalevsky: "Dmitry Kabalevsky",
  Lecuona: "Ernesto Lecuona",
  Mouret: "Jean-Joseph Mouret",
  "Samuel Augustus Ward": "Samuel Augustus Ward",
  Waldteufel: "Émile Waldteufel",
};

const FOLK =
  /tradi?tional|folk|spi?ritual|carol\b|ballad|hymn|nursery|sea shanty|bible song|mother goose|old english|^african.american$/i;
const PEOPLE =
  /^(American|English|French|Scottish|Irish|German|Welsh|Polish|Italian|Spanish|Mexican|Czech|Russian|Israeli|Jewish|African|Japanese|Chinese|Jamaican|Latin)/;
const PERSON = /^\p{Lu}[\p{L}.'’-]*( (van|von|de|di|la|\p{Lu}[\p{L}.'’-]*)){1,3}$/u;
/** Places, second titles and the like, which also stand there. */
const NOT_A_PERSON =
  /level|niveau|pieces|position|song|dance|primer|classics|music|page|chord|lyrics|theme|transl|united states|netherlands|philippines|guts|compagnie|courtin/i;

/** Who wrote it and who arranged it, from the page's title and the lines over the first staff. */
export function creditsOf(full: string, heading: readonly string[], usual: string) {
  const lines = heading.map((line) => line.replace(/\s+/g, " ").trim());
  const arranged = lines.findIndex((line) => /^arr(anged|\.|:)/i.test(line));
  const arranger = lines[arranged]?.replace(/^arr(anged)?[.:]*\s*(by)?:?\s*/i, "").trim() || usual;

  const bracket = /\s*\(([^()]+)\)$/.exec(full);
  const inside = bracket?.[1] ?? "";
  const named = inside && (RECENT[inside] ?? fullNameOf(inside));
  const folk = FOLK.test(inside) || PEOPLE.test(inside);
  const title = bracket && (named || folk) ? full.slice(0, bracket.index) : full;
  if (named) return { title, composer: named, arranger };

  const written = lines.map((line) => line.replace(/^(music|composed|written)( by)?:?\s+/i, ""));
  const known = written.map(fullNameOf).find((name, i) => name && !/lyrics|words/i.test(lines[i]));
  if (known) return { title, composer: known, arranger };
  if (folk || lines.some((line) => FOLK.test(line) && line !== title))
    return { title, composer: "Traditional", arranger };
  // The composer's line is the one over the arranger's.
  const above = written[arranged - 1] ?? "";
  if (PERSON.test(above) && !NOT_A_PERSON.test(above) && !title.includes(above))
    return { title, composer: above, arranger };
  return { title, composer: arranged < 0 && lines.includes(usual) ? usual : "", arranger };
}

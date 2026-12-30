// The two sites with free PDF arrangements for beginners, and how to read their pages.
import { titleOf } from "../catalogue/names.ts";

export type SiteName = "gmajor" | "makingmusicfun";

export interface Listing {
  /** The last part of the page's address. */
  name: string;
  page: string;
  /** What the site itself says about difficulty. */
  level: string;
}

export interface Site {
  /** Where the list of pieces is. */
  index: string;
  list(index: string): Listing[];
  isScore(href: string): boolean;
  title(html: string): string;
  arranger: string;
  /** The highest level a piece can get here, by what the site calls it: 1 to 4. */
  hardest: Record<string, number>;
}

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&([a-z])(uml|acute|grave|circ|cedil|tilde);/gi, (_, letter: string, mark: string) =>
      (letter + ACCENTS[mark]).normalize("NFC"),
    )
    .replace(/&(\w+);/g, (all, name: string) => ENTITIES[name] ?? all)
    .replace(/\s+/g, " ")
    .trim();

const ENTITIES: Record<string, string> = {
  amp: "&",
  quot: '"',
  apos: "'",
  rsquo: "’",
  lsquo: "‘",
  nbsp: " ",
};

/** As combining marks. */
const ACCENTS: Record<string, string> = {
  uml: "\u0308",
  acute: "\u0301",
  grave: "\u0300",
  circ: "\u0302",
  cedil: "\u0327",
  tilde: "\u0303",
};

export const SITES: Record<SiteName, Site> = {
  gmajor: {
    index: "https://gmajormusictheory.org/sitemap.xml",
    list: (xml) =>
      [...xml.matchAll(/<loc>([^<]*)/g)].flatMap(([, page]) => {
        const found =
          /\/Freebies\/(FirstPieces|Primer|Level[1-4]|Classics|Intermediate)\/[^/]+\/([^/]+)\.html$/.exec(
            page,
          );
        return found ? [{ name: found[2], page, level: found[1] }] : [];
      }),
    isScore: () => true,
    title: (html) =>
      titleOf(
        text(/<title>([\s\S]*?)<\/title>/.exec(html)?.[1] ?? "")
          .replace(/ — Free Piano Music!$/, "")
          .replace(/\s*(--|,\s?(long|short) version|\s\/ no (flats|sharps)).*$/, "")
          .replace(/(\p{Ll}{3})(\p{Lu}\p{Ll}{2})/u, (all, end: string, start: string) =>
            /(Mac|Mc|De)$/.test(end) ? all : `${end} / ${start}`,
          )
          .replace(/(\S)\(/, "$1 (")
          .replace(/\s*\/\s*/g, " / ")
          .replace(/ \/ \(/, " (")
          .replace(/"King" now.*$|\s*(\(arranged\))?\s+by [A-Z][\w. ]+$/, "")
          .replace(/ or"/, ' or "')
          .replace(/:(?=\S)/, ": ")
          .replace(/\s*\([^()]*(arrangement|version|practice)[^()]*\)|(?<=Echo)practice.*$/gi, ""),
      ),
    arranger: "Gilbert DeBenedetti",
    hardest: { FirstPieces: 1, Primer: 1, Level1: 1, Level2: 2, Level3: 2, Level4: 3 },
  },
  makingmusicfun: {
    index: "https://www.makingmusicfun.net/htm/printit_piano_sheet_music_index",
    list: (html) =>
      html
        .split('class="sm-card ')
        .slice(1)
        .flatMap((card) => {
          if (!card.startsWith("is-pdf") || !card.includes("sm-badge-free")) return [];
          const page = /href="([^"]+)"\s+class="sm-card-thumb-link/.exec(card)?.[1];
          const level = />\s*(Level \d)[^<]*</.exec(card)?.[1] ?? "";
          return page ? [{ name: page.replace(/^.*\//, ""), page, level }] : [];
        }),
    isScore: (href) => href.includes("sheet_music"),
    title: (html) =>
      titleOf(
        text(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? "")
          .replace(/\s*\| .*$/, "")
          .replace(/^'([^']+)'(?= from)/, "$1"),
      ),
    arranger: "Making Music Fun",
    hardest: { "Level 1": 1, "Level 2": 2, "Level 3": 2, "Level 4": 3 },
  },
};

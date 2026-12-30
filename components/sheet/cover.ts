import type { EngravedSheet, EngraveRequest } from "./engraving";
import { withoutFingering } from "./fingering";

/** A strip small enough for a card, in CSS pixels. */
export const COVER = { width: 360, height: 144, zoom: 0.76 };

/** Room beside the staves: braces and bar numbers are printed left of them. */
const EDGE = { left: 14, right: 4 };

/** Change this when covers look different, so stored ones are drawn again. */
export const COVER_VERSION = 3;

/**
 * What to engrave for a cover. The height is generous, so only the zoom decides the size. Metronome
 * marks are left out: their little note needs a music font of 100 kB in every picture.
 */
export const coverRequest = (musicxml: string): EngraveRequest => ({
  musicxml: withoutFingering(opening(musicxml)).replace(METRONOME, ""),
  width: COVER.width - EDGE.left - EDGE.right,
  height: 3400,
  zoom: COVER.zoom,
});

/**
 * The first line of a score as one picture, to be used in an <img>. That keeps thousands of shapes
 * out of the page, but the page's styles do not reach inside, so it brings the few it needs.
 */
export function coverSvg(sheet: EngravedSheet): string {
  const { width, height } = COVER;
  const { svg, height: printed } = sheet.systems[0];
  // A line with very high and low notes is shown smaller rather than cut off.
  const tall = Math.max(height, printed + 8);
  const box = [-EDGE.left, Math.round((printed - tall) / 2), width, Math.round(tall)];
  const font = /font-family="(?!Times)/.test(svg) ? sheet.fontCss : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="${box.join(" ")}"><style>${STYLE}${font}</style>${svg}</svg>`;
}

/** More bars than fit on one line, so the line breaks where it would in the whole piece. */
const OPENING_BARS = 12;

/** The first bars of every part: engraving a whole sonata for one line takes seconds. */
export const opening = (musicxml: string) =>
  musicxml.replace(/<part\b[^>]*>[\s\S]*?<\/part>/g, (part) => {
    let bars = 0;
    return part.replace(/<measure\b[\s\S]*?<\/measure>\s*/g, (bar) =>
      ++bars > OPENING_BARS ? "" : bar,
    );
  });

const METRONOME = /<direction\b(?:(?!<\/direction>)[\s\S])*?<metronome\b[\s\S]*?<\/direction>/g;

/** The parts of sheet.css that printed music without marks needs. */
const STYLE = `
svg{color:#17191d;fill:currentColor;font-family:"Times New Roman",Times,serif}
ellipse,path,polygon,polyline,rect{stroke:currentColor}
.ending,.reh,.tempo{font-weight:bold}
.dir,.dynam,.mNum{font-style:italic}
.placeholder{visibility:hidden}
`;

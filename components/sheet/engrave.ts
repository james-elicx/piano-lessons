import type { VerovioOptions } from "verovio";
import { type EngravedSheet, type EngraveRequest, SYSTEM_GAP } from "./engraving";
import { readSystem } from "./geometry";

/** The part of Verovio's toolkit used here, so tests and both hosts can share this file. */
export interface Toolkit {
  setOptions(options: VerovioOptions): void;
  loadData(data: string): boolean;
  redoLayout(): void;
  getPageCount(): number;
  renderToSVG(page: number): string;
}

/** Verovio's staff space at scale 100 and its default unit. */
const SPACE_AT_FULL_SCALE = 18;
/** Staff space that reads comfortably from a metre away: an 11 mm staff on a laptop. */
const COMFORTABLE = 11;
/** Below this a second system is not worth its size, and one larger system is shown instead. */
const SMALLEST_FOR_TWO = 8.6;
/** The same two sizes when there is a letter to read in every notehead. */
const COMFORTABLE_NAMES = 15;
const SMALLEST_NAMES_FOR_TWO = 13;
/** Narrower than this many staff spaces, bars would sit one to a line. */
const NARROWEST = 40;
const OPTIONS: VerovioOptions = {
  breaks: "auto",
  breaksNoWidow: true,
  // A page too low for more than one system: each system becomes an SVG of its own.
  pageHeight: 100,
  adjustPageHeight: true,
  header: "none",
  footer: "none",
  pageMarginTop: 0,
  pageMarginBottom: 0,
  pageMarginLeft: 0,
  pageMarginRight: 0,
  svgViewBox: true,
  font: "Bravura",
  fingeringScale: 0.8,
  spacingStaff: 10,
  spacingBraceGroup: 10,
  spacingLinear: 0.28,
  spacingNonLinear: 0.6,
  staffLineWidth: 0.15,
  svgAdditionalAttribute: ["staff@n", "slur@startid", "tie@startid", "fing@startid"],
};

export class Engraver {
  private loaded: string | null = null;

  constructor(private readonly toolkit: Toolkit) {}

  engrave(request: EngraveRequest): EngravedSheet {
    const [usual, smallestForTwo] = request.names
      ? [COMFORTABLE_NAMES, SMALLEST_NAMES_FOR_TWO]
      : [COMFORTABLE, SMALLEST_FOR_TWO];
    const comfortable = Math.min(usual * request.zoom, request.width / NARROWEST);
    let space = comfortable;
    let sheet = this.layOut(request.musicxml, request.width, space);
    // Systems change height when bars move between them, so check the choice against the result.
    for (let attempt = 0; attempt < 3; attempt++) {
      const better = Math.min(comfortable, spaceThatFits(sheet, request.height, smallestForTwo));
      if (better > space * 0.985 && better < space * 1.04) break;
      space = better;
      sheet = this.layOut(request.musicxml, request.width, space);
    }
    return sheet;
  }

  private layOut(musicxml: string, width: number, space: number): EngravedSheet {
    this.toolkit.setOptions({
      ...OPTIONS,
      pageWidth: Math.round((width * SPACE_AT_FULL_SCALE) / space),
    });
    if (this.loaded === musicxml) this.toolkit.redoLayout();
    else {
      this.loaded = null;
      if (!this.toolkit.loadData(withoutLayout(musicxml)))
        throw new Error("Verovio rejected the score");
      this.loaded = musicxml;
    }
    const pages = Array.from({ length: this.toolkit.getPageCount() }, (_, i) =>
      this.toolkit.renderToSVG(i + 1),
    );
    const systems = pages.map((page) => readSystem(page, width)).filter((s) => s.measures.length);
    if (!systems.length) throw new Error("Verovio printed nothing");
    return {
      systems,
      space,
      fontCss: [...new Set(pages.join("").match(/@font-face\s*{[^}]*}/g))].join("\n"),
    };
  }
}

/** The largest staff space at which two systems fit the height, or one when two would be tiny. */
function spaceThatFits({ systems, space }: EngravedSheet, height: number, smallestForTwo: number) {
  const heights = systems.map((system) => system.height / space).sort((a, b) => a - b);
  const tallest = heights[heights.length - 1];
  const usual = heights[Math.floor((heights.length - 1) * 0.8)];
  // Alone, a system still leaves the top of the next one in sight.
  const one = Math.min(height / tallest, height / (usual + SYSTEM_GAP + 1));
  const two = height / (usual * 2 + SYSTEM_GAP);
  return two >= smallestForTwo ? Math.min(one, two) : one;
}

/** Page breaks and part names belong to the printed edition, not to this window. */
const withoutLayout = (musicxml: string) =>
  musicxml
    .replace(/<print\b[^>]*\/>|<print\b[\s\S]*?<\/print>/g, "")
    .replace(/<(part-name|part-abbreviation)\b[^>]*>[^<]*<\/\1>/g, "<$1></$1>")
    .replace(/<(part-name-display|part-abbreviation-display)\b[\s\S]*?<\/\1>/g, "");

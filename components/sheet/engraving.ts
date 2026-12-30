/** What the engraver is asked for and what it returns. All lengths are CSS pixels. */

/** White between two systems, in staff spaces. */
export const SYSTEM_GAP = 2;

export interface EngraveRequest {
  /** MusicXML as it should be printed, fingering already decided. */
  musicxml: string;
  /** Space for the systems themselves, margins excluded. */
  width: number;
  height: number;
  /** 1 is the size that reads well from a metre away. */
  zoom: number;
  /** There are names in the noteheads, so print large enough to read them from the piano. */
  names?: boolean;
}

/** A printed notehead. `left` and `right` include its accidental and dots. */
export interface Head {
  x: number;
  y: number;
  halfWidth: number;
  /** A filled notehead, a quarter or shorter. */
  solid: boolean;
  left: number;
  right: number;
}

export interface EngravedMeasure {
  /** `id` of the <measure> in the MusicXML. */
  id: string;
  left: number;
  /** Where the music begins: `left`, or past the clef and signatures when those are printed here. */
  start: number;
  right: number;
}

export interface EngravedSystem {
  svg: string;
  width: number;
  height: number;
  /** First line of the top staff and last line of the bottom staff. */
  staffTop: number;
  staffBottom: number;
  measures: EngravedMeasure[];
  /** By the `id` of the <note> in the MusicXML. */
  heads: Record<string, Head>;
  /** Number of the staff each notehead is printed on, by <note> id. */
  staffOf: Record<string, string>;
  /** Centre of each printed rest, by <note> id. */
  rests: Record<string, number>;
}

export interface EngravedSheet {
  systems: EngravedSystem[];
  /** Distance between two staff lines: the unit everything drawn on the sheet is sized in. */
  space: number;
  /** @font-face rules the printed text needs, shared by all systems. */
  fontCss: string;
}

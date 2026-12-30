/** Preferences of the practice screen, shared by all pieces. */
export interface PracticeSettings {
  showHands: boolean;
  /** Falling notes above the keys. */
  showNotes: boolean;
  /** Note names on the keys: none, only those the practised bars use, or all of them. */
  labels: "none" | "practice" | "all";
  /** Finger numbers above and below the staves. */
  showFingering: boolean;
  /** Each note's name inside its notehead. */
  showNames: boolean;
  metronome: boolean;
  /** The app plays the hand the learner is not practising. */
  accompany: boolean;
  /** Sound the learner's own notes, for a MIDI keyboard that is silent by itself. */
  midiSound: boolean;
  /** 0 to 1. */
  volume: number;
  /** Subtracted from played times. Positive when the piano reports late. */
  latencyMs: number;
  /** 1 is the normal size. */
  sheetZoom: number;
}

export const DEFAULT_SETTINGS: PracticeSettings = {
  showHands: true,
  showNotes: true,
  labels: "practice",
  showFingering: true,
  showNames: true,
  metronome: true,
  accompany: true,
  midiSound: false,
  volume: 0.8,
  latencyMs: 0,
  sheetZoom: 1,
};

const LABELS: readonly unknown[] = [
  "none",
  "practice",
  "all",
] satisfies PracticeSettings["labels"][];

/** Accepts whatever an older or newer version stored and keeps each value that still makes sense. */
export function readSettings(stored: unknown): PracticeSettings {
  const from = (typeof stored === "object" && stored !== null ? stored : {}) as Record<
    string,
    unknown
  >;
  const flag = (
    key:
      | "showHands"
      | "showNotes"
      | "showFingering"
      | "showNames"
      | "metronome"
      | "accompany"
      | "midiSound",
  ) => (typeof from[key] === "boolean" ? from[key] : DEFAULT_SETTINGS[key]);
  const number = (key: "volume" | "latencyMs" | "sheetZoom", min: number, max: number) => {
    const value = from[key];
    return typeof value === "number" && Number.isFinite(value)
      ? Math.min(max, Math.max(min, value))
      : DEFAULT_SETTINGS[key];
  };
  return {
    showHands: flag("showHands"),
    showNotes: flag("showNotes"),
    labels: LABELS.includes(from.labels)
      ? (from.labels as PracticeSettings["labels"])
      : DEFAULT_SETTINGS.labels,
    showFingering: flag("showFingering"),
    showNames: flag("showNames"),
    metronome: flag("metronome"),
    accompany: flag("accompany"),
    midiSound: flag("midiSound"),
    volume: number("volume", 0, 1),
    latencyMs: number("latencyMs", -200, 400),
    sheetZoom: number("sheetZoom", 0.5, 2.5),
  };
}

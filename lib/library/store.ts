// Where pieces, progress and preferences are kept: in this browser for a guest, on the server for
// someone who is signed in. The rest of the app does not need to know which.
import { currentAccount } from "@/lib/account/current";
import type { PieceProgress } from "@/lib/lesson/types";
import type { Reading } from "@/lib/reading/progress";
import { libraryChanges } from "./changes";
import * as local from "./local";
import * as remote from "./remote";
import type { PracticeSettings } from "./settings";
import type { LibraryEntry } from "./summary";
import type { StoredPiece } from "./types";

export { StorageError } from "./db";
export { DEFAULT_SETTINGS, type PracticeSettings } from "./settings";
export type { LibraryEntry } from "./summary";

export interface Store {
  /** Most recently used first. Never loads a score. */
  listPieces(): Promise<LibraryEntry[]>;
  getPiece(id: string): Promise<StoredPiece | null>;
  renamePiece(id: string, names: { title: string; composer: string }): Promise<void>;
  /** Forgets a piece and its progress. Returns how to undo it. */
  deletePiece(id: string): Promise<(() => Promise<void>) | null>;
  getProgress(pieceId: string): Promise<PieceProgress>;
  /** `share` is the part of the lesson passed, 0 to 1, from `lessonProgress` in lib/lesson. */
  saveProgress(progress: PieceProgress, share: number): Promise<void>;
  /** Marks the piece as practised now, which also moves it to the top of the list. */
  touchPiece(id: string): Promise<void>;
  /** Never fails: without storage the defaults still let the learner play. */
  getSettings(): Promise<PracticeSettings>;
  /** Merges `changes` into what is stored. */
  saveSettings(changes: Partial<PracticeSettings>): Promise<void>;
  /** Which notes the learner can read. */
  getReading(): Promise<Reading>;
  saveReading(reading: Reading): Promise<void>;
  /** By `favouriteKey` in ./browse, the latest first. */
  getFavourites(): Promise<string[]>;
  saveFavourite(key: string, on: boolean): Promise<void>;
}

const store = (): Store => (currentAccount() ? remote : local);

export const listPieces: Store["listPieces"] = () => store().listPieces();
export const getPiece: Store["getPiece"] = (id) => store().getPiece(id);
export const renamePiece: Store["renamePiece"] = (id, names) => store().renamePiece(id, names);
export const deletePiece: Store["deletePiece"] = (id) => store().deletePiece(id);
export const getProgress: Store["getProgress"] = (id) => store().getProgress(id);
export const saveProgress: Store["saveProgress"] = (progress, share) =>
  store().saveProgress(progress, share);
export const touchPiece: Store["touchPiece"] = (id) => store().touchPiece(id);
export const getSettings: Store["getSettings"] = () => store().getSettings();
export const saveSettings: Store["saveSettings"] = (changes) => store().saveSettings(changes);
export const getReading: Store["getReading"] = () => store().getReading();
export const saveReading: Store["saveReading"] = (reading) => store().saveReading(reading);
export const getFavourites: Store["getFavourites"] = () => store().getFavourites();
export const saveFavourite: Store["saveFavourite"] = (key, on) => store().saveFavourite(key, on);

/** Calls back after any change to the library, made here or in another tab. */
export const onLibraryChange = (listener: () => void) => libraryChanges.listen(listener);

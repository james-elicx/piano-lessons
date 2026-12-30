// Everything of someone who is signed in, on the server. ./local.ts is the same for a guest.
// A piece has the id of its score, or of the starter it is.
import type { Level } from "@/lib/lesson/level";
import type { PieceProgress } from "@/lib/lesson/types";
import { type Reading, readReading } from "@/lib/reading/progress";
import { api, get, orNull, send } from "./api";
import { type CataloguePiece, scoreFile } from "./catalogue";
import { libraryChanges, scoreChanges } from "./changes";
import { StorageError } from "./db";
import { DEFAULT_SETTINGS, type PracticeSettings, readSettings } from "./settings";
import { STARTERS } from "./starters";
import { byRecent, type LibraryEntry } from "./summary";
import type { StoredPiece } from "./types";

/** A row of /api/library. A starter has no names there: the app knows them. */
export type PieceRow = Omit<LibraryEntry, "source" | "title"> & { title: string | null };

const changed = () => libraryChanges.report();
const starterOf = (id: string) => STARTERS.find((starter) => starter.id === id);
const sourceOf = (id: string): StoredPiece["source"] => {
  const starter = starterOf(id);
  return starter
    ? { kind: "starter", fileName: starter.file }
    : { kind: "score", fileName: scoreFile(id) };
};

export const listPieces = async () => entriesOf(await get<PieceRow[]>("/api/library"));

/** The latest first. */
export const entriesOf = (rows: readonly PieceRow[]): LibraryEntry[] =>
  rows
    .flatMap((row): LibraryEntry[] => {
      const { title, composer, level } = starterOf(row.id) ?? row;
      // A starter that no longer comes with the app has no title.
      return title ? [{ ...row, title, composer, level, source: sourceOf(row.id) }] : [];
    })
    .sort(byRecent);

export const hasScore = (id: string) =>
  api(`/api/scores/${id}`)
    .then(() => true, orNull)
    .then(Boolean);

/** Kept from the preview or the shelf to the lesson, because reading a score takes a moment. */
let latest: StoredPiece | null = null;
/** An upload can put a newer version in its place. */
let listening = false;

export async function getPiece(id: string): Promise<StoredPiece | null> {
  if (latest?.id === id) return latest;
  if (!listening) scoreChanges.listen(() => (latest = null));
  listening = true;
  const names = starterOf(id) ?? (await get<CataloguePiece>(`/api/scores/${id}`).catch(orNull));
  if (!names) return null;
  const source = sourceOf(id);
  const [bytes, { importFile }, { assignFingering }] = await Promise.all([
    // The same address can have a newer version now, whatever the browser was told before.
    api(source.fileName, { cache: "no-cache" }).then((response) => response.arrayBuffer()),
    import("@/lib/import"),
    import("@/lib/fingering"),
  ]);
  const { musicxml, score } = await importFile(source.fileName, bytes);
  const { title, composer } = names;
  latest = {
    id,
    addedAt: 0,
    lastPractisedAt: null,
    musicxml,
    score: assignFingering({ ...score, title, composer }),
    source,
  };
  return latest;
}

/** What `PATCH /api/scores/<id>` takes. All but the names only for somebody's own file. */
export interface ScoreChange {
  title: string;
  composer: string;
  arranger?: string;
  level?: Level;
  genres?: string[];
  /** "" for none. */
  page?: string;
}

export async function editScore(id: string, change: ScoreChange) {
  await send("PATCH", `/api/scores/${id}`, change);
  latest = null;
  scoreChanges.report();
  changed();
}

export const renamePiece = (id: string, names: { title: string; composer: string }) =>
  editScore(id, names);

const pieceUrl = (id: string) => `/api/library/${encodeURIComponent(id)}`;

/** What `PUT /api/library/<id>` takes. What is left out stays as it is. */
export interface PieceChange {
  practisedAt?: number;
  addedAt?: number;
  /** 0 to 1. */
  share?: number;
  lastStepId?: string | null;
  /** Only those that changed. */
  steps?: PieceProgress["steps"];
}

export const changePiece = (id: string, change: PieceChange) => send("PUT", pieceUrl(id), change);

/** The score stays: only what this user did with it goes. */
export async function deletePiece(id: string) {
  const [progress, entry] = await Promise.all([
    getProgress(id),
    listPieces().then((entries) => entries.find((known) => known.id === id)),
  ]);
  await send("DELETE", pieceUrl(id));
  saved.delete(id);
  changed();
  if (!entry) return null;
  return async () => {
    await changePiece(id, {
      addedAt: entry.addedAt,
      practisedAt: entry.lastPractisedAt ?? undefined,
      share: entry.progress,
      lastStepId: progress.lastStepId,
      steps: progress.steps,
    });
    changed();
  };
}

/** Steps as the server has them, to only send those that are new. */
const saved = new Map<string, PieceProgress["steps"]>();

export async function getProgress(pieceId: string): Promise<PieceProgress> {
  const progress = await get<Omit<PieceProgress, "pieceId">>(pieceUrl(pieceId));
  saved.set(pieceId, progress.steps);
  return { pieceId, ...progress };
}

export async function saveProgress({ pieceId, steps, lastStepId }: PieceProgress, share: number) {
  const known = saved.get(pieceId) ?? {};
  const news = Object.entries(steps).filter(
    ([id, step]) => known[id]?.lastPlayedAt !== step.lastPlayedAt,
  );
  await changePiece(pieceId, { steps: Object.fromEntries(news), lastStepId, share });
  saved.set(pieceId, steps);
  changed();
}

export async function touchPiece(id: string) {
  await changePiece(id, { practisedAt: Date.now() });
  changed();
}

/** A slider or a round of notes saves many times in a row. Only the last of them is sent. */
class Later<T> {
  private waiting: T | null = null;
  private sending: Promise<void> | null = null;
  private go = () => {};

  constructor(
    private readonly merge: (before: T | null, next: T) => T,
    private readonly send: (value: T) => Promise<unknown>,
  ) {}

  save(next: T): Promise<void> {
    this.waiting = this.merge(this.waiting, next);
    this.sending ??= new Promise<void>((resolve) => {
      this.go = resolve;
      setTimeout(resolve, 1500);
      addEventListener("pagehide", () => resolve(), { once: true });
    }).then(async () => {
      const value = this.waiting!;
      this.waiting = this.sending = null;
      await this.send(value);
    });
    return this.sending;
  }

  /** Before reading, so that what was just saved is in it. */
  async settle() {
    this.go();
    await this.sending?.catch(() => {});
  }
}

export interface Preferences {
  /** Null until they are saved for the first time. */
  settings: unknown;
  reading: unknown;
}

export const getPreferences = () => get<Preferences>("/api/preferences");

const settings = new Later<Partial<PracticeSettings>>(
  (before, next) => ({ ...before, ...next }),
  (changes) => send("PUT", "/api/preferences", { settings: changes }),
);
const reading = new Later<Reading>(
  (_, next) => next,
  (next) => send("PUT", "/api/preferences", { reading: next }),
);

export async function getSettings(): Promise<PracticeSettings> {
  try {
    await settings.settle();
    return readSettings((await getPreferences()).settings);
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export const saveSettings = (changes: Partial<PracticeSettings>) => settings.save(changes);

/** What is saved replaces what was there, so that has to be read first. */
let readingLoaded = false;

export async function getReading(): Promise<Reading> {
  await reading.settle();
  const stored = readReading((await getPreferences()).reading);
  readingLoaded = true;
  return stored;
}

export async function saveReading(next: Reading) {
  if (!readingLoaded)
    throw new StorageError(
      "What you can read could not be loaded, so this round is not saved. Reload the page.",
    );
  await reading.save(next);
}

export const getFavourites = () => get<string[]>("/api/favourites");

export async function saveFavourite(key: string, on: boolean) {
  await send("PUT", "/api/favourites", { key, on });
  changed();
}

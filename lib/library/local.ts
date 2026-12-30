// Everything a guest keeps, in this browser. ./remote.ts is the same for someone who is signed in.
import type { PieceProgress } from "@/lib/lesson/types";
import { type Reading, readReading } from "@/lib/reading/progress";
import type { ImportedPiece } from "@/lib/score/types";
import { libraryChanges } from "./changes";
import { rememberGuest } from "./first-view";
import { ask, type StoreName, transact } from "./db";
import { DEFAULT_SETTINGS, readSettings, type PracticeSettings } from "./settings";
import { byRecent, entryFor, type LibraryEntry, type LocalEntry } from "./summary";
import type { StoredPiece } from "./types";

const changed = () => {
  rememberGuest(true);
  libraryChanges.report();
};

/** Most recently used first. Never loads a score. */
export async function listPieces(): Promise<LibraryEntry[]> {
  const entries = await transact(["entries"], "readonly", (store) =>
    ask<LibraryEntry[]>(store("entries").getAll()),
  );
  return entries.sort(byRecent);
}

export async function getPiece(id: string): Promise<StoredPiece | null> {
  return transact(["entries", "pieces"], "readonly", async (store) => {
    const entry = await ask<LibraryEntry | undefined>(store("entries").get(id));
    const piece = await ask<StoredPiece | undefined>(store("pieces").get(id));
    return entry && piece ? { ...piece, lastPractisedAt: entry.lastPractisedAt } : null;
  });
}

/**
 * Fills in the fingering and saves the piece. Music that is already in the library is not added
 * twice: the existing entry comes back with `existing: true`, with its progress untouched.
 */
export async function addPiece(
  imported: ImportedPiece,
): Promise<LibraryEntry & { existing: boolean }> {
  const [{ assignFingering }, { levelOf }] = await Promise.all([
    import("@/lib/fingering"),
    import("@/lib/lesson/level"),
  ]);
  const now = Date.now();
  const entry = { ...entryFor(imported, newId(), now), level: levelOf(imported.score) };
  const piece: StoredPiece = {
    id: entry.id,
    addedAt: now,
    lastPractisedAt: null,
    musicxml: imported.musicxml,
    score: assignFingering({ ...imported.score, title: entry.title, composer: entry.composer }),
    source: imported.source,
  };
  // Looking and adding share one transaction, so two tabs cannot both add the same piece.
  const saved = await transact(["entries", "pieces"], "readwrite", async (store) => {
    const known = await ask<LocalEntry | undefined>(
      store("entries").index("fingerprint").get(entry.fingerprint),
    );
    if (known) return { ...known, existing: true };
    store("entries").add(entry);
    store("pieces").add(piece);
    return { ...entry, existing: false };
  });
  if (!saved.existing) {
    keepFromEviction();
    changed();
  }
  return saved;
}

export async function renamePiece(
  id: string,
  { title, composer }: { title: string; composer: string },
): Promise<void> {
  const names = { title: title.trim() || "Untitled", composer: composer.trim() };
  await transact(["entries", "pieces"], "readwrite", async (store) => {
    const entry = await ask<LibraryEntry | undefined>(store("entries").get(id));
    const piece = await ask<StoredPiece | undefined>(store("pieces").get(id));
    if (!entry || !piece) return;
    store("entries").put({ ...entry, ...names });
    store("pieces").put({ ...piece, score: { ...piece.score, ...names } });
  });
  changed();
}

/** Returns how to undo it. */
export async function deletePiece(id: string): Promise<(() => Promise<void>) | null> {
  const stores: StoreName[] = ["entries", "pieces", "progress", "covers"];
  const undo = await transact(stores, "readwrite", async (store) => {
    const entry = await ask<LibraryEntry | undefined>(store("entries").get(id));
    const piece = await ask<StoredPiece | undefined>(store("pieces").get(id));
    const progress = await ask<PieceProgress | undefined>(store("progress").get(id));
    store("entries").delete(id);
    store("pieces").delete(id);
    store("progress").delete(id);
    store("covers").delete(IDBKeyRange.bound([id], [id, []]));
    if (!entry || !piece) return null;
    return async () => {
      await transact(["entries", "pieces", "progress"], "readwrite", async (again) => {
        again("entries").put(entry);
        again("pieces").put(piece);
        if (progress) again("progress").put(progress);
      });
      changed();
    };
  });
  changed();
  return undo;
}

/** A picture of the first lines, as SVG text. A new version of how covers look has its own. */
export const getCover = (id: string, version: number): Promise<string | undefined> =>
  transact(["covers"], "readonly", (store) =>
    ask<string | undefined>(store("covers").get([id, version])),
  );

export const saveCover = (id: string, version: number, svg: string): Promise<void> =>
  transact(["covers"], "readwrite", async (store) => void store("covers").put(svg, [id, version]));

export async function getProgress(pieceId: string): Promise<PieceProgress> {
  const progress = await transact(["progress"], "readonly", (store) =>
    ask<PieceProgress | undefined>(store("progress").get(pieceId)),
  );
  return progress ?? { pieceId, steps: {}, lastStepId: null };
}

/** `share` is the part of the lesson passed, 0 to 1, from `lessonProgress` in lib/lesson. */
export async function saveProgress(progress: PieceProgress, share: number): Promise<void> {
  await transact(["entries", "progress"], "readwrite", async (store) => {
    const entry = await ask<LibraryEntry | undefined>(store("entries").get(progress.pieceId));
    // Deleted in another tab: do not leave progress behind without a piece.
    if (!entry) return;
    store("progress").put(progress);
    store("entries").put({ ...entry, progress: Math.min(1, Math.max(0, share)) });
  });
  changed();
}

/** Marks the piece as practised now, which also moves it to the top of the list. */
export async function touchPiece(id: string): Promise<void> {
  await transact(["entries"], "readwrite", async (store) => {
    const entry = await ask<LibraryEntry | undefined>(store("entries").get(id));
    if (entry) store("entries").put({ ...entry, lastPractisedAt: Date.now() });
  });
  changed();
}

const SETTINGS_KEY = "practice";

/** Never fails: without storage the defaults still let the learner play. */
export async function getSettings(): Promise<PracticeSettings> {
  try {
    return readSettings(
      await transact(["settings"], "readonly", (store) =>
        ask<unknown>(store("settings").get(SETTINGS_KEY)),
      ),
    );
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(changes: Partial<PracticeSettings>): Promise<void> {
  await transact(["settings"], "readwrite", async (store) => {
    const stored = readSettings(await ask<unknown>(store("settings").get(SETTINGS_KEY)));
    store("settings").put(readSettings({ ...stored, ...changes }), SETTINGS_KEY);
  });
}

const READING_KEY = "reading";

/** Which notes the learner can read. */
export const getReading = (): Promise<Reading> =>
  transact(["settings"], "readonly", async (store) =>
    readReading(await ask<unknown>(store("settings").get(READING_KEY))),
  );

export const saveReading = (reading: Reading): Promise<void> =>
  transact(["settings"], "readwrite", async (store) => {
    store("settings").put(reading, READING_KEY);
    rememberGuest(true);
  });

const FAVOURITES_KEY = "favourites";

/** By `favouriteKey` in ./browse, the latest first. */
export const getFavourites = (): Promise<string[]> =>
  transact(["settings"], "readonly", async (store) =>
    readFavourites(await ask<unknown>(store("settings").get(FAVOURITES_KEY))),
  );

export async function saveFavourite(key: string, on: boolean): Promise<void> {
  await transact(["settings"], "readwrite", async (store) => {
    const others = readFavourites(await ask<unknown>(store("settings").get(FAVOURITES_KEY))).filter(
      (known) => known !== key,
    );
    store("settings").put(on ? [key, ...others] : others, FAVOURITES_KEY);
  });
  if (on) keepFromEviction();
  changed();
}

const readFavourites = (stored: unknown): string[] =>
  Array.isArray(stored) ? stored.filter((key) => typeof key === "string") : [];

/** Browsers may clear site data when disk space runs low, unless asked not to. */
function keepFromEviction() {
  void navigator.storage?.persist?.().catch(() => false);
}

const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

// Takes what a guest did in this browser into the account they signed in to.
import { type Reading, readReading } from "@/lib/reading/progress";
import { type CataloguePiece, loadCatalogue, oldFile, scoreFile, scoreIdOf } from "./catalogue";
import { libraryChanges, scoreChanges } from "./changes";
import * as local from "./local";
import * as remote from "./remote";
import { STARTERS } from "./starters";
import type { LibraryEntry } from "./summary";
import { type DrawCover, uploadFiles } from "./upload";

/** How many pieces are waiting here. A guest who only looked around has none. */
export const waitingHere = async () => (await local.listPieces()).length;

/** Each piece leaves this browser once it has arrived, so trying again carries on. */
export async function moveToAccount(draw: DrawCover): Promise<void> {
  const [entries, there, catalogue] = await Promise.all([
    local.listPieces(),
    remote.listPieces(),
    loadCatalogue(true),
  ]);
  const byFile = new Map(
    catalogue.flatMap((piece) => {
      const old = oldFile(piece);
      return old ? [[old, piece] as const] : [];
    }),
  );
  const shares = new Map(there.map(({ id, progress }) => [id, progress]));
  /** Favourites of pieces that had a name of their own here. */
  const newKeys = new Map<string, string>();

  for (const entry of entries) {
    const id = await destination(entry, byFile, draw);
    const [here, known] = await Promise.all([local.getProgress(entry.id), remote.getProgress(id)]);
    const steps = Object.entries(here.steps).filter(
      ([step, { lastPlayedAt }]) => lastPlayedAt > (known.steps[step]?.lastPlayedAt ?? 0),
    );
    await remote.changePiece(id, {
      addedAt: entry.addedAt,
      practisedAt: entry.lastPractisedAt ?? undefined,
      share: Math.max(entry.progress, shares.get(id) ?? 0),
      lastStepId: here.lastStepId,
      steps: Object.fromEntries(steps),
    });
    if (!STARTERS.some((starter) => starter.id === id)) newKeys.set(entry.id, scoreFile(id));
    await local.deletePiece(entry.id);
  }

  // Oldest first, so they end up in the same order.
  for (const key of (await local.getFavourites()).reverse()) {
    const piece = byFile.get(key);
    await remote.saveFavourite(newKeys.get(key) ?? (piece ? scoreFile(piece.id) : key), true);
    await local.saveFavourite(key, false);
  }

  const { settings, reading } = await remote.getPreferences();
  if (!settings) await remote.saveSettings(await local.getSettings());
  await remote.getReading();
  await remote.saveReading(joined(await local.getReading(), readReading(reading)));
  libraryChanges.report();
  scoreChanges.report();
}

/** The id the piece has on the server. Music that is not there yet is uploaded. */
async function destination(
  entry: LibraryEntry,
  byFile: ReadonlyMap<string, CataloguePiece>,
  draw: DrawCover,
): Promise<string> {
  const { kind, fileName } = entry.source;
  const starter = kind === "starter" && STARTERS.find(({ file }) => file === fileName);
  if (starter) return starter.id;
  const id = scoreIdOf(fileName) ?? byFile.get(fileName)?.id;
  if (id && (await remote.hasScore(id))) return id;

  const piece = await local.getPiece(entry.id);
  if (!piece) throw new Error(`${entry.title} is no longer in this browser`);
  let moved: string | null = null;
  await uploadFiles(
    [
      {
        name: `${entry.title}.musicxml`,
        arrayBuffer: () => new Blob([piece.musicxml]).arrayBuffer(),
      },
    ],
    {
      audience: "me",
      draw,
      signal: new AbortController().signal,
      onOutcome: (_, outcome) => {
        if (!outcome.ok) throw new Error(outcome.message);
        moved = outcome.id;
      },
    },
  );
  await remote.renamePiece(moved!, { title: entry.title, composer: entry.composer });
  return moved!;
}

/** For each note, whichever was played last. */
export function joined(a: Reading, b: Reading): Reading {
  const notes = { ...a.notes };
  for (const [id, skill] of Object.entries(b.notes))
    if (!notes[id] || skill.at > notes[id].at) notes[id] = skill;
  return { ...b, introduced: Math.max(a.introduced, b.introduced), notes };
}

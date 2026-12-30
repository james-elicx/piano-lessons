import { ImportError, type ImportedPiece, type ImportWarning } from "@/lib/score/types";
import { StorageError } from "./db";
import { addPiece } from "./local";
import type { LibraryEntry } from "./summary";

/** `message` says what happened, `hint` what to do. Both are shown as they are. */
export interface Failure {
  ok: false;
  message: string;
  hint?: string;
}

export type ImportOutcome =
  | { ok: true; entry: LibraryEntry; existing: boolean; warnings: ImportWarning[] }
  | Failure;

/** The parts of a browser File this needs. */
export interface ReadableFile {
  name: string;
  arrayBuffer(): Promise<ArrayBuffer>;
}

const defaults = {
  // The importer is only loaded once somebody imports something.
  parse: async (name: string, bytes: ArrayBuffer): Promise<ImportedPiece> =>
    (await import("@/lib/import")).importFile(name, bytes),
  save: addPiece,
};

/** Dropped folders end up here too. */
export const UNREADABLE: Failure = {
  ok: false,
  message: "This could not be opened.",
  hint: "If it is a folder, open it and choose the files inside.",
};

/** Puts into words why a file did not become a piece. */
export function explain(error: unknown, fileName: string): Failure {
  if (error instanceof ImportError) return { ok: false, message: error.message, hint: error.hint };
  if (error instanceof StorageError) return { ok: false, message: error.message };
  console.error(`Import of ${fileName} failed`, error);
  return {
    ok: false,
    message: "This file could not be turned into a lesson.",
    hint: "Open it in MuseScore, export it as MusicXML and try that file.",
  };
}

/** Reads one file and puts it in the library of this browser. Never throws. */
export async function addFile(
  file: ReadableFile,
  source?: ImportedPiece["source"],
  { parse, save } = defaults,
  /** Better than what the file says about itself. */
  names?: { title: string; composer: string },
): Promise<ImportOutcome> {
  try {
    let bytes: ArrayBuffer;
    try {
      bytes = await file.arrayBuffer();
    } catch {
      return UNREADABLE;
    }
    const imported = await parse(file.name, bytes);
    const named = names ? { ...imported, score: { ...imported.score, ...names } } : imported;
    const { existing, ...entry } = await save(source ? { ...named, source } : named);
    return { ok: true, entry, existing, warnings: imported.score.warnings };
  } catch (error) {
    return explain(error, file.name);
  }
}

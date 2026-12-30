import { type ImportedPiece, ImportError, type Score } from "@/lib/score/types";
import { parseXml, serializeXml } from "./musicxml/dom";
import { perform } from "./musicxml/perform";
import { readPiece } from "./musicxml/read";
import { prepareSheet, readTitles } from "./musicxml/sheet";

/** Reads MusicXML text into a playable score and the exact sheet that goes with it. */
export function importMusicXml(xml: string, fileName: string): ImportedPiece {
  const { root, parts, warnings } = prepareSheet(parseXml(xml));
  const piece = readPiece(parts);
  const { warnings: playing, ...performance } = perform(piece);
  if (piece.transposedBy % 12)
    warnings.push({
      code: "unsupported",
      message:
        "This part is written for a transposing instrument, so the keys to play differ from the printed notes.",
    });

  const score: Score = {
    version: 1,
    ...readTitles(root, fileName),
    ...performance,
    warnings: [...warnings, ...playing],
  };
  validate(score);
  return { score, musicxml: serializeXml(root), source: { kind: "musicxml", fileName } };
}

/** The last line of defence: practising on a broken timeline is worse than a refused import. */
function validate(score: Score): void {
  if (!score.notes.some((note) => !note.grace))
    throw new ImportError(
      "This file has no piano notes in it.",
      "Check that the score has notes for a pitched instrument, then export it again.",
    );
  let beat = 0;
  const measuresFit = score.measures.every((measure) => {
    const fits = Math.abs(measure.onset - beat) < 1e-6 && measure.length > 0;
    beat = measure.onset + measure.length;
    return fits;
  });
  const notesFit = score.notes.every(
    (note, i) =>
      Number.isFinite(note.onset) &&
      Number.isFinite(note.duration) &&
      note.duration > 0 &&
      note.onset >= (score.notes[i - 1]?.onset ?? 0),
  );
  const ids = new Set(score.notes.map((note) => note.id));
  const temposFit =
    score.tempos[0]?.onset === 0 && score.tempos.every(({ bpm }) => bpm > 0 && bpm < Infinity);
  if (!measuresFit || !notesFit || !temposFit || ids.size !== score.notes.length)
    throw new ImportError(
      "The rhythm in this file does not add up, so it cannot be turned into a lesson.",
      "Open it in MuseScore, export it as MusicXML again, then import the new file.",
    );
}

import { type ImportedPiece, ImportError } from "@/lib/score/types";
import { readArchive } from "./archive";
import { decodeText, midiStart, startsWith, toArrayBuffer } from "./content";
import { importMusicXml } from "./musicxml";

const EXPORT_HINT =
  "In MuseScore, choose File > Export and pick MusicXML, or download the MusicXML or MIDI version of the piece.";

/** Programs whose own files are closed formats, by file extension. */
const EDITORS: Record<string, string> = {
  mscz: "MuseScore",
  mscx: "MuseScore",
  sib: "Sibelius",
  mus: "Finale",
  musx: "Finale",
  dorico: "Dorico",
  gp: "Guitar Pro",
  gp3: "Guitar Pro",
  gp4: "Guitar Pro",
  gp5: "Guitar Pro",
  gpx: "Guitar Pro",
};

/** Imports any supported file. The content decides what it is, because names are often wrong. */
export async function importFile(name: string, bytes: ArrayBuffer): Promise<ImportedPiece> {
  try {
    return await read(name, new Uint8Array(bytes));
  } catch (error) {
    if (error instanceof ImportError) throw error;
    console.error(error);
    throw new ImportError(
      "This file could not be read.",
      "Export or download it again, then import the new copy.",
    );
  }
}

async function read(name: string, bytes: Uint8Array): Promise<ImportedPiece> {
  if (!bytes.length)
    throw new ImportError("This file is empty.", "Export or download it again, then import it.");
  const extension = name.match(/\.(\w+)$/)?.[1].toLowerCase() ?? "";

  if (startsWith(bytes, "PK\u0003\u0004")) {
    const entry = readArchive(bytes);
    if (entry.kind === "editor") throw editorFile("MuseScore");
    return importMusicXml(decodeText(entry.bytes), name);
  }
  const midi = midiStart(bytes);
  if (midi !== null) return importMidi(name, bytes.slice(midi));
  if (isPicture(bytes))
    throw new ImportError(
      "A PDF or photo is only a picture of the notes, so it cannot be turned into a lesson yet.",
      EXPORT_HINT,
    );

  const text = decodeText(bytes);
  if (/<museScore[\s>]/.test(text.slice(0, 2000))) throw editorFile("MuseScore");
  if (/^\s*<(?:!doctype\s+html|html)[\s>]/i.test(text))
    throw new ImportError(
      "This is a web page, not a sheet music file.",
      "Use the site's download button for MusicXML or MIDI, then import that file.",
    );
  if (/^\s*</.test(text)) return importMusicXml(text, name);

  if (EDITORS[extension]) throw editorFile(EDITORS[extension]);
  if (["musicxml", "xml", "mxl", "mid", "midi"].includes(extension))
    throw new ImportError(
      "This file is damaged and cannot be read.",
      "Export or download it again, then import the new copy.",
    );
  throw new ImportError(
    "This kind of file cannot be imported.",
    "Import a MusicXML file (.musicxml or .mxl) or a MIDI file (.mid).",
  );
}

const editorFile = (program: string) =>
  new ImportError(
    `${program} files can only be opened in ${program}.`,
    program === "MuseScore"
      ? EXPORT_HINT
      : `Open it in ${program}, export it as MusicXML, then import that file.`,
  );

async function importMidi(name: string, bytes: Uint8Array): Promise<ImportedPiece> {
  const { midiToMusicXml } = await import("./midi");
  const { musicxml, warnings } = midiToMusicXml(toArrayBuffer(bytes), name);
  const piece = importMusicXml(musicxml, name);
  const known = new Set(warnings.map((warning) => warning.code));
  return {
    ...piece,
    score: {
      ...piece.score,
      warnings: [
        ...warnings,
        ...piece.score.warnings.filter((warning) => !known.has(warning.code)),
      ],
    },
    source: { kind: "midi", fileName: name },
  };
}

function isPicture(bytes: Uint8Array): boolean {
  if (
    ["\u0089PNG", "\u00ff\u00d8\u00ff", "GIF8", "II*\0", "MM\0*"].some((m) => startsWith(bytes, m))
  )
    return true;
  if (startsWith(bytes, "RIFF") && startsWith(bytes, "WEBP", 8)) return true;
  if (startsWith(bytes, "ftyp", 4)) return true;
  // Some PDFs have a few bytes of junk in front.
  for (let i = 0; i < Math.min(bytes.length, 1024); i++)
    if (startsWith(bytes, "%PDF-", i)) return true;
  return false;
}

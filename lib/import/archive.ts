import { unzipSync } from "fflate";
import { ImportError } from "@/lib/score/types";

/** Far above any real score. A bigger entry is a mistake or an attack. */
const MAX_BYTES = 64 * 1024 * 1024;

/** Finds the MusicXML inside a .mxl file, or recognises a MuseScore .mscz. */
export function readArchive(
  bytes: Uint8Array,
  most = MAX_BYTES,
): { kind: "musicxml"; bytes: Uint8Array } | { kind: "editor" } {
  const sizes = new Map<string, number>();
  try {
    unzipSync(bytes, {
      filter: (file) => {
        sizes.set(file.name, file.originalSize);
        return false;
      },
    });
  } catch {
    throw damaged();
  }
  const names = [...sizes.keys()];
  if (names.some((name) => /\.mscx$/i.test(name))) return { kind: "editor" };

  const extract = (name: string) => {
    if ((sizes.get(name) ?? 0) > most)
      throw new ImportError(
        "This file is too large to be a piano score.",
        "Export only the piano part as MusicXML, then import that file.",
      );
    try {
      const entry = unzipSync(bytes, { filter: (file) => file.name === name })[name];
      if (entry) return entry;
    } catch {
      // Reported below.
    }
    throw damaged();
  };

  const isMusic = (name: string) => /\.(?:musicxml|xml)$/i.test(name) && !/^META-INF\//i.test(name);
  const container = names.find((name) => /^META-INF\/container\.xml$/i.test(name));
  const listed = container ? rootFile(new TextDecoder().decode(extract(container))) : null;
  const music =
    names.find((name) => name === listed) ??
    names.filter((name) => isMusic(name) && !/(?:^|\/)(?:\.|__MACOSX)/.test(name))[0];
  if (!music)
    throw new ImportError(
      "This archive has no sheet music in it.",
      "Unpack it first, then import the MusicXML or MIDI file inside.",
    );
  return { kind: "musicxml", bytes: extract(music) };
}

const damaged = () =>
  new ImportError(
    "This compressed file is damaged and cannot be opened.",
    "Export or download it again, then import the new copy.",
  );

/** The first root file is the score. Others are renderings such as a PDF. */
function rootFile(container: string): string | null {
  const path = container.match(/<(?:\w+:)?rootfile\b[^>]*\bfull-path=["']([^"']+)["']/)?.[1];
  return (
    path
      ?.replaceAll("&amp;", "&")
      .replaceAll("&apos;", "'")
      .replaceAll("&quot;", '"')
      .replace(/^\.?\//, "") ?? null
  );
}

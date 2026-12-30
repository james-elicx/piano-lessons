import { readArchive } from "./archive";

/** Far above any real score, and little enough for the server's memory. */
const MOST_BYTES = 20 * 1024 * 1024;

/** The MusicXML of a file that was imported once before. Works without a DOM, so on the server too. */
export async function musicXmlIn(bytes: Uint8Array): Promise<string | null> {
  if (startsWith(bytes, "PK\u0003\u0004")) {
    const entry = readArchive(bytes, MOST_BYTES);
    return entry.kind === "musicxml" ? decodeText(entry.bytes) : null;
  }
  const midi = midiStart(bytes);
  if (midi !== null) {
    const { midiToMusicXml } = await import("./midi");
    return midiToMusicXml(toArrayBuffer(bytes.slice(midi)), "").musicxml;
  }
  return decodeText(bytes);
}

export const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer => {
  const buffer = new ArrayBuffer(bytes.length);
  new Uint8Array(buffer).set(bytes);
  return buffer;
};

export function startsWith(bytes: Uint8Array, text: string, at = 0): boolean {
  return Array.from(text).every((char, i) => bytes[at + i] === char.charCodeAt(0));
}

/** Where the MIDI data starts, also inside the RIFF wrapper of older Windows files. */
export function midiStart(bytes: Uint8Array): number | null {
  if (startsWith(bytes, "MThd")) return 0;
  if (startsWith(bytes, "RIFF") && startsWith(bytes, "RMID", 8))
    for (let i = 12; i < Math.min(bytes.length, 4096); i++)
      if (startsWith(bytes, "MThd", i)) return i;
  return null;
}

/** Decodes by byte order mark, then by the encoding the XML declares, then as UTF-8. */
export function decodeText(bytes: Uint8Array): string {
  const [a, b] = bytes;
  let encoding = "utf-8";
  if ((a === 0xff && b === 0xfe) || (a === 0x3c && b === 0)) encoding = "utf-16le";
  else if ((a === 0xfe && b === 0xff) || (a === 0 && b === 0x3c)) encoding = "utf-16be";
  else {
    const head = String.fromCharCode(...bytes.subarray(0, 200));
    const declared = head.match(/^\W*<\?xml[^>]*encoding=["']([\w-]+)["']/)?.[1];
    if (declared && !/^utf-?16/i.test(declared)) encoding = declared;
  }
  try {
    return new TextDecoder(encoding).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { strToU8, zipSync } from "fflate";
import { expect, test } from "vite-plus/test";
import { importFile } from "@/lib/import";
import { ImportError } from "@/lib/score/types";
import { attributes, line, score } from "./fixtures/musicxml/build";

const xml = score(
  [{ bars: [attributes() + line("C4:4")] }],
  "<movement-title>Für Elise</movement-title>",
);
const buffer = (bytes: Uint8Array) => Uint8Array.from(bytes).buffer;
const text = (value: string) => buffer(strToU8(value));
const zip = (files: Record<string, string>) =>
  buffer(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))));
const container = (path: string) =>
  `<?xml version="1.0"?><container><rootfiles><rootfile full-path="${path}" media-type="application/vnd.recordare.musicxml+xml"/><rootfile full-path="score.pdf" media-type="application/pdf"/></rootfiles></container>`;

async function failure(name: string, bytes: ArrayBuffer): Promise<ImportError> {
  const error = await importFile(name, bytes).then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(ImportError);
  return error as ImportError;
}

test("plain MusicXML in UTF-8, UTF-16 and Latin-1", async () => {
  const utf16 = (little: boolean) => {
    const source = `\ufeff${xml.replace("UTF-8", "UTF-16")}`;
    const view = new DataView(new ArrayBuffer(source.length * 2));
    for (let i = 0; i < source.length; i++) view.setUint16(i * 2, source.charCodeAt(i), little);
    return view.buffer;
  };
  const latin1 = Uint8Array.from(xml.replace("UTF-8", "ISO-8859-1"), (c) => c.charCodeAt(0));
  for (const bytes of [
    text(xml),
    text(`\ufeff${xml}`),
    utf16(true),
    utf16(false),
    buffer(latin1),
  ]) {
    const piece = await importFile("elise.xml", bytes);
    expect(piece.score.title).toBe("Für Elise");
    expect(piece.source).toEqual({ kind: "musicxml", fileName: "elise.xml" });
    expect(piece.musicxml).toContain('encoding="UTF-8"');
  }
});

test("compressed .mxl, found through its container or without one", async () => {
  const listed = zip({
    "META-INF/container.xml": container("music/score.xml"),
    "other.xml": "<nothing/>",
    "music/score.xml": xml,
  });
  expect((await importFile("a.mxl", listed)).score.notes).toHaveLength(1);
  // The extension does not matter, and neither does a missing or wrong container.
  expect((await importFile("a.zip", zip({ "score.musicxml": xml }))).score.notes).toHaveLength(1);
  const wrong = zip({ "META-INF/container.xml": container("gone.xml"), "score.xml": xml });
  expect((await importFile("a.mxl", wrong)).score.notes).toHaveLength(1);
});

test("a .mxl that would unpack to something huge is refused", async () => {
  const bomb = buffer(zipSync({ "score.xml": new Uint8Array(65 * 1024 * 1024) }));
  expect((await failure("a.mxl", bomb)).message).toContain("too large");
});

test("PDFs and photos explain what to do instead", async () => {
  const files = [
    ["a.pdf", "%PDF-1.7"],
    ["scan.musicxml", "junk%PDF-1.4"],
  ] as const;
  for (const [name, content] of files) {
    const error = await failure(name, text(content));
    expect(error.message).toContain("picture of the notes");
    expect(error.hint).toContain("File > Export");
  }
  const png = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
  expect((await failure("a.png", buffer(png))).message).toContain("picture of the notes");
});

test("files of notation programs ask for an export", async () => {
  const mscz = zip({ "META-INF/container.xml": container("a.mscx"), "a.mscx": "<museScore/>" });
  for (const bytes of [
    mscz,
    text('<?xml version="1.0"?>\n<museScore version="4.20"></museScore>'),
  ]) {
    const error = await failure("a.mscz", bytes);
    expect(error.message).toContain("MuseScore");
    expect(error.hint).toContain("File > Export");
  }
  expect((await failure("a.sib", text("binary"))).message).toContain("Sibelius");
});

test("anything else fails with one clear sentence", async () => {
  const empty = score([{ bars: [attributes() + line("R:4")] }]);
  const cases: [string, ArrayBuffer, RegExp][] = [
    ["a.xml", text(""), /empty/],
    ["a.xml", text(xml.slice(0, -40)), /damaged/],
    ["a.xml", text("<html><body>Not found</body></html>"), /web page/],
    ["a.xml", text("<rss><channel/></rss>"), /not sheet music/],
    ["a.mxl", text("PK\u0003\u0004 broken"), /damaged/],
    ["a.mxl", zip({ "readme.txt": "hi" }), /no sheet music/],
    ["a.musicxml", text("hello"), /damaged/],
    ["a.txt", text("hello"), /cannot be imported/],
    ["a.xml", text(empty), /no piano notes/],
  ];
  for (const [name, bytes, message] of cases)
    expect((await failure(name, bytes)).message).toMatch(message);
});

test("MIDI files take the same path and keep their kind", async () => {
  const { Midi } = await import("@tonejs/midi");
  const midi = new Midi();
  midi.header.setTempo(100);
  const track = midi.addTrack();
  ["C4", "D4", "E4", "F4"].forEach((name, i) =>
    track.addNote({ name, ticks: i * midi.header.ppq, durationTicks: midi.header.ppq }),
  );
  const piece = await importFile("scale.mid", buffer(midi.toArray()));
  expect(piece.source).toEqual({ kind: "midi", fileName: "scale.mid" });
  expect(piece.score.notes.map((n) => [n.name, n.onset])).toEqual([
    ["C4", 0],
    ["D4", 1],
    ["E4", 2],
    ["F4", 3],
  ]);
  const seen = piece.score.warnings.map((w) => w.code);
  expect(new Set(seen).size).toBe(seen.length);
});

test("a realistic MuseScore export imports from its bytes", async () => {
  const bytes = readFileSync(
    new URL("./fixtures/musicxml/musescore-waltz.musicxml", `file://${__dirname}/`),
  );
  expect((await importFile("waltz.musicxml", buffer(bytes))).score.notes.length).toBeGreaterThan(
    60,
  );
});

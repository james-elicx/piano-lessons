import { describe, expect, it } from "vite-plus/test";
import { barCount, clock, percent, shortName, shortTitle } from "@/components/library/format";
import { odeToJoy } from "@/lib/dev/fixture";
import { addFile } from "@/lib/library/add-file";
import { StorageError } from "@/lib/library/db";
import { DEFAULT_SETTINGS, readSettings } from "@/lib/library/settings";
import { byRecent, entryFor, fingerprintOf } from "@/lib/library/summary";
import { ImportError, type ImportedPiece } from "@/lib/score/types";

const ode = (): ImportedPiece => ({
  ...odeToJoy(),
  source: { kind: "musicxml", fileName: "ode.musicxml" },
});

describe("list entry", () => {
  it("summarises the piece without its score", () => {
    const entry = entryFor(ode(), "a", 1000);
    expect(entry).toMatchObject({
      id: "a",
      title: "Ode to Joy",
      composer: "Ludwig van Beethoven",
      bars: 8,
      seconds: 20,
      progress: 0,
      addedAt: 1000,
      lastPractisedAt: null,
    });
    expect(JSON.stringify(entry).length).toBeLessThan(500);
  });

  it("counts printed bars but the length of the performance when a repeat is unrolled", () => {
    const piece = ode();
    const { score } = piece;
    score.measures.push(
      ...score.measures.map((bar) => ({
        ...bar,
        index: bar.index + 8,
        onset: bar.onset + 32,
        pass: 2,
      })),
    );
    score.length = 64;
    expect(entryFor(piece, "a", 0)).toMatchObject({ bars: 8, seconds: 40 });
  });

  it("falls back to a readable file name when the score has no title", () => {
    const piece = ode();
    piece.score.title = " ";
    piece.source.fileName = "starters/minuet_in-g.mxl";
    expect(entryFor(piece, "a", 0).title).toBe("minuet in g");
  });

  it("puts the last used piece first, counting a new import as used", () => {
    const at = (id: string, addedAt: number, lastPractisedAt: number | null) => ({
      ...entryFor(ode(), id, addedAt),
      lastPractisedAt,
    });
    const order = [at("old", 1, null), at("practised", 2, 50), at("new", 40, null)].sort(byRecent);
    expect(order.map((entry) => entry.id)).toEqual(["practised", "new", "old"]);
  });
});

describe("recognising the same music", () => {
  const { musicxml } = odeToJoy();

  it("ignores the title and the export date", () => {
    const renamed = musicxml
      .replace("Ode to Joy", "Ode to Joy (1)")
      .replace(
        "<creator",
        "<encoding><encoding-date>2026-01-02</encoding-date></encoding><creator",
      );
    const dated = musicxml.replace(
      "<creator",
      "<encoding><encoding-date>2026-12-24</encoding-date></encoding><creator",
    );
    expect(fingerprintOf(renamed)).toBe(fingerprintOf(dated));
  });

  it("notices a single changed note", () => {
    expect(fingerprintOf(musicxml.replace("<step>E</step>", "<step>D</step>"))).not.toBe(
      fingerprintOf(musicxml),
    );
  });
});

describe("settings", () => {
  it("uses defaults for anything missing or broken and keeps the rest", () => {
    expect(readSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(
      readSettings({ volume: 7, latencyMs: Number.NaN, labels: "solfege", showHands: false, x: 1 }),
    ).toEqual({ ...DEFAULT_SETTINGS, volume: 1, showHands: false });
  });
});

describe("adding a file", () => {
  const file = { name: "ode.musicxml", arrayBuffer: async () => new ArrayBuffer(1) };
  const save = async (piece: ImportedPiece) => ({ ...entryFor(piece, "a", 0), existing: false });

  it("passes the importer's warnings on", async () => {
    const warnings = [{ code: "hands-guessed" as const, message: "Hands were split by pitch." }];
    const parse = async () => ({ ...ode(), score: { ...ode().score, warnings } });
    expect(await addFile(file, undefined, { parse, save })).toMatchObject({
      ok: true,
      existing: false,
      warnings,
      entry: { title: "Ode to Joy" },
    });
  });

  it("records a starter as a starter", async () => {
    const source = { kind: "starter" as const, fileName: "ode.musicxml" };
    const outcome = await addFile(file, source, { parse: async () => ode(), save });
    expect(outcome).toMatchObject({ entry: { source } });
  });

  it("shows the importer's explanation and hint", async () => {
    const parse = async () => {
      throw new ImportError("PDF files are pictures of music.", "Get the MusicXML instead.");
    };
    expect(await addFile(file, undefined, { parse, save })).toEqual({
      ok: false,
      message: "PDF files are pictures of music.",
      hint: "Get the MusicXML instead.",
    });
  });

  it("explains full storage and unreadable drops", async () => {
    const full = async () => {
      throw new StorageError("There is no room left.");
    };
    expect(await addFile(file, undefined, { parse: async () => ode(), save: full })).toEqual({
      ok: false,
      message: "There is no room left.",
    });
    const folder = { name: "scores", arrayBuffer: () => Promise.reject(new Error("folder")) };
    expect(await addFile(folder, undefined, { parse: async () => ode(), save })).toMatchObject({
      ok: false,
      hint: expect.stringContaining("folder"),
    });
  });
});

describe("words", () => {
  it("never claims a started lesson is empty or an unfinished one is done", () => {
    expect([0, 0.001, 0.5, 0.999, 1].map(percent)).toEqual(["0%", "1%", "50%", "99%", "100%"]);
  });

  it("shortens a long name but not other words", () => {
    expect(
      [
        "Ludwig van Beethoven",
        "Johann Sebastian Bach",
        "J. S. Bach",
        "Traditional, arr. by Ann",
      ].map(shortName),
    ).toEqual(["L. van Beethoven", "J. S. Bach", "J. S. Bach", "Traditional, arr. by Ann"]);
  });

  it("writes lengths and bars", () => {
    for (const title of [
      "Canon in D (easy arrangement)",
      "Canon in D for easy piano",
      "Canon in D",
    ])
      expect(shortTitle(title)).toBe("Canon in D");
    expect(shortTitle("Symphony No. 5 (1st movement) Piano solo")).toBe(
      "Symphony No. 5 (1st movement)",
    );
    expect(shortTitle("(Sittin' On) The Dock")).toBe("(Sittin' On) The Dock");
    expect([clock(20), clock(185.4), barCount(1)]).toEqual(["0:20", "3:05", "1 bar"]);
  });
});

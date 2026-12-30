import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { joined } from "@/lib/library/move";
import { packScore, unpackScore } from "@/lib/library/packed";
import { readDetails, type ScoreInfo } from "@/lib/library/score-info";
import { type Audience, uploadFiles, type UploadOutcome } from "@/lib/library/upload";
import { NEW_READING } from "@/lib/reading/progress";

const INFO: ScoreInfo = {
  source: "pdmx",
  origin: "42",
  arranger: "Ann",
  user: null,
  level: 2,
  bars: 16,
  seconds: 60,
  views: 1000,
  favourites: 10,
  rating: 4.53,
  ratings: 20,
  genres: ["classical"],
  year: 2018,
  licence: "cc0",
};
const DETAILS = { title: "Für Elise", composer: "Ludwig van Beethoven", info: INFO };
const COVER = "<svg></svg>";
const MXL = zipSync({ "score.xml": strToU8("<score-partwise/>") });

const packed = (change: Partial<ScoreInfo> = {}) =>
  packScore(MXL, { ...DETAILS, info: { ...INFO, ...change } as ScoreInfo, cover: COVER });

describe("packed scores", () => {
  it("carry what is known and the picture, and leave the music alone", () => {
    expect(unpackScore(packed())).toEqual({ ...DETAILS, cover: COVER });
    expect(strFromU8(unzipSync(packed())["score.xml"])).toBe("<score-partwise/>");
  });

  it("are the same file each time, so they are recognised", () => {
    expect(packed()).toEqual(packed());
  });

  it("are not confused with other files", () => {
    expect(unpackScore(MXL)).toBeNull();
    expect(unpackScore(strToU8("PK, but not a zip"))).toBeNull();
    expect(unpackScore(strToU8("<score-partwise/>"))).toBeNull();
  });
});

describe("what a file says about itself", () => {
  it("is refused without a title, a level or a known source", () => {
    expect(readDetails(DETAILS)).toEqual(DETAILS);
    for (const change of [{ title: " " }, { info: { ...INFO, level: 9 } }, { info: { level: 1 } }])
      expect(readDetails({ ...DETAILS, ...change })).toBeNull();
  });

  it("cannot put a script in a link", () => {
    for (const source of ["gmajor", "upload"])
      for (const page of ["javascript:alert(1)", "https://"]) {
        const info = { ...INFO, source, page };
        expect(readDetails({ ...DETAILS, info })?.info).not.toHaveProperty("page");
      }
  });
});

describe("uploading", () => {
  afterEach(() => vi.unstubAllGlobals());

  const file = (name: string, bytes: Uint8Array) => ({
    name,
    arrayBuffer: async () => bytes.slice().buffer,
  });
  const open = file("open.mxl", packed());
  const doubtful = file("doubtful.mxl", packed({ conflict: true } as Partial<ScoreInfo>));

  /** A server that knows some files, and what it was asked. */
  function server({ known = false, updated = false, answers = [] as number[] } = {}) {
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      if (url === "/api/scores/known") {
        const { hashes } = JSON.parse(init.body as string) as { hashes: string[] };
        return Response.json(
          known ? hashes.map((hash) => ({ hash, id: "old", title: "Old", public: false })) : [],
        );
      }
      if (init.method === "PATCH") {
        calls.push(`${url} ${init.body as string}`);
        return new Response(null, { status: 204 });
      }
      const form = init.body as FormData;
      const isPublic = form.get("public") === "true";
      calls.push(isPublic ? "public" : "private");
      const status = answers.shift() ?? 201;
      if (status !== 201) return Response.json({ error: "No room" }, { status });
      const { title } = JSON.parse(form.get("details") as string) as { title: string };
      return Response.json({
        // A newer version is as visible as the older one was: here, only to its owner.
        piece: { id: "new", title, ...(isPublic && !updated && { public: true }) },
        existing: false,
        updated,
      });
    });
    return calls;
  }

  async function run(files: ReturnType<typeof file>[], audience: Audience) {
    const outcomes = new Map<string, UploadOutcome>();
    await uploadFiles(files, {
      audience,
      signal: new AbortController().signal,
      onOutcome: ({ name }, outcome) => outcomes.set(name, outcome),
    });
    return outcomes;
  }

  it("makes public only what has an open licence, unless told otherwise", async () => {
    server();
    // By name: they are sent side by side, so either can be done first.
    const visible = async (audience: Audience) => {
      const outcomes = await run([open, doubtful], audience);
      return [open, doubtful].map(({ name }) => {
        const outcome = outcomes.get(name);
        return outcome?.ok && outcome.public;
      });
    };
    expect(await visible("open")).toEqual([true, false]);
    expect(await visible("me")).toEqual([false, false]);
    expect(await visible("everyone")).toEqual([true, true]);
  });

  it("does not send a file again, or publish one that was made private", async () => {
    const calls = server({ known: true });
    expect((await run([open], "open")).get("open.mxl")).toMatchObject({
      ok: true,
      existing: true,
      public: false,
    });
    expect(calls).toEqual([]);
    await run([open], "everyone");
    expect(calls).toEqual(['/api/scores/old {"public":true}']);
  });

  it("says when a newer version took an older one's place, and publishes it only when told", async () => {
    const calls = server({ updated: true });
    expect((await run([open], "open")).get("open.mxl")).toMatchObject({
      ok: true,
      existing: false,
      updated: true,
      public: false,
    });
    expect(calls).toEqual(["public"]);
    expect((await run([open], "everyone")).get("open.mxl")).toMatchObject({ public: true });
    expect(calls.slice(1)).toEqual(["public", '/api/scores/new {"public":true}']);
  });

  it("says what is wrong with one file and carries on with the others", async () => {
    server({ answers: [507] });
    const outcomes = await run([open, file("folder", new Uint8Array())], "me");
    expect(outcomes.get("open.mxl")).toEqual({ ok: false, message: "No room" });
    expect(outcomes.get("folder")).toMatchObject({ ok: false, message: "This file is empty." });
  });

  it("tries again when the server is only busy", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 500 });
    const calls = server({ answers: [503] });
    expect((await run([open], "me")).get("open.mxl")).toMatchObject({ ok: true });
    expect(calls).toHaveLength(2);
    vi.useRealTimers();
  });
});

describe("taking a guest's reading along", () => {
  it("keeps the latest of each note", () => {
    const note = (at: number) => ({ recent: [1000], at });
    const here = { ...NEW_READING, introduced: 9, notes: { a: note(5), b: note(1) } };
    const there = { ...NEW_READING, introduced: 7, notes: { a: note(2), b: note(3), c: note(1) } };
    expect(joined(here, there)).toMatchObject({
      introduced: 9,
      notes: { a: { at: 5 }, b: { at: 3 }, c: { at: 1 } },
    });
  });
});

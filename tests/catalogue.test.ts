import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import {
  browse,
  browseItems,
  favouriteKey,
  type Filters,
  isFiltered,
  NO_FILTERS,
  sourceNameOf,
} from "@/lib/library/browse";
import {
  isOpenLicence,
  loadCatalogue,
  type MuseScorePiece,
  oldFile,
  linkOf,
  pageOf,
  scoreFile,
  scoreIdOf,
  siteOf,
  type UploadedPiece,
  type WebPiece,
} from "@/lib/library/catalogue";
import { STARTERS } from "@/lib/library/starters";
import type { LibraryEntry } from "@/lib/library/summary";
import { isOldMusic } from "@/scripts/catalogue/composers";
import { composerOf, repair, titleOf, withoutComposer } from "@/scripts/catalogue/names";

const piece = (id: string, change: Partial<MuseScorePiece> = {}): MuseScorePiece => ({
  id,
  origin: id,
  public: true,
  source: "pdmx",
  title: `Piece ${id}`,
  composer: "",
  arranger: "Someone",
  user: 1,
  level: 2,
  bars: 16,
  seconds: 60,
  views: 1000,
  favourites: 10,
  rating: 4.5,
  ratings: 20,
  genres: [],
  year: 2018,
  licence: "cc0",
  ...change,
});

const WEB: WebPiece = {
  id: "gmajor-4ScarboroughFair",
  source: "gmajor",
  title: "Scarborough Fair",
  composer: "Traditional",
  arranger: "Gilbert DeBenedetti",
  level: 1,
  bars: 20,
  seconds: 50,
  genres: [],
  page: "https://example.org/scarborough.html",
  licence: "manual-check",
};

const entry = (id: string, source: LibraryEntry["source"], change: Partial<LibraryEntry> = {}) =>
  ({
    id,
    title: `Entry ${id}`,
    composer: "",
    source,
    bars: 8,
    seconds: 30,
    level: 1,
    progress: 0,
    lastPractisedAt: null,
    ...change,
  }) as LibraryEntry;

const CATALOGUE = [
  piece("1", { title: "Für Elise", composer: "Ludwig van Beethoven", views: 90, level: 3 }),
  piece("2", {
    title: "Humoresque",
    composer: "Antonín Dvořák",
    views: 500,
    favourites: 20,
    seconds: 20,
  }),
  piece("3", { title: "Episode", views: 9000, genres: ["pop"], check: true, favourites: 50 }),
  piece("4", { title: "Ode", views: 300, genres: ["pop", "rock"], conflict: true, level: 4 }),
];

const titles = (change: Partial<Filters>, items = browseItems([], [], CATALOGUE)) =>
  browse(items, { ...NO_FILTERS, ...change }).map((item) => item.title);

describe("what there is to browse", () => {
  it("puts the learner's music first, then what is built in, then the most popular", () => {
    const own = entry("mine", { kind: "musicxml", fileName: "a.musicxml" });
    const found = browse(browseItems([own], STARTERS.slice(0, 1), CATALOGUE), NO_FILTERS);
    expect(found.map((item) => item.source)).toEqual(["own", "built-in", ...Array(4).fill("pdmx")]);
    expect(found[2].title).toBe("Episode");
  });

  it("shows an opened piece once, with its popularity and its own progress", () => {
    const opened = entry("x", { kind: "score", fileName: scoreFile("2") }, { progress: 0.5 });
    const items = browseItems([opened], [], CATALOGUE);
    expect(items).toHaveLength(4);
    expect(items[0]).toMatchObject({
      source: "pdmx",
      level: 2,
      entry: { progress: 0.5 },
      catalogue: { id: "2", views: 500 },
    });
  });

  it("keeps an opened piece whose catalogue is gone", () => {
    const opened = entry("x", { kind: "score", fileName: scoreFile("2") });
    expect(browseItems([opened], [], [])).toMatchObject([{ source: "shared", level: 1 }]);
  });
});

describe("pieces from the sites for beginners", () => {
  const items = browseItems([], [], [...CATALOGUE, WEB]);

  it("say where they are from and that the licence needs a person", () => {
    expect(titles({ source: "gmajor" }, items)).toEqual(["Scarborough Fair"]);
    expect(titles({ rights: "manual" }, items)).toEqual(["Scarborough Fair"]);
    expect(titles({ rights: "clear" }, items)).not.toContain("Scarborough Fair");
    expect(pageOf(WEB)).toBe(WEB.page);
    expect(pageOf(CATALOGUE[0])).toBe("https://musescore.com/user/1/scores/1");
  });

  it("come after what is well known and before what few people chose", () => {
    expect(titles({}, items)).toEqual([
      "Episode",
      "Scarborough Fair",
      "Humoresque",
      "Für Elise",
      "Ode",
    ]);
    expect(titles({ sort: "views" }, items).at(-1)).toBe("Scarborough Fair");
    expect(titles({ sort: "rating" }, items).at(-1)).toBe("Scarborough Fair");
  });

  it("stand among the well-known scores by their place on flowkey", () => {
    const song = (id: string, rank?: number): WebPiece => ({
      ...WEB,
      id,
      title: id,
      source: "flowkey",
      page: undefined,
      rank,
    });
    const shared = (favourites: number): MuseScorePiece => ({
      ...CATALOGUE[0],
      id: String(favourites),
      title: String(favourites),
      favourites,
    });
    const all = [
      song("last", 2000),
      song("first", 0),
      song("unknown"),
      shared(20_000),
      shared(100),
    ];
    expect(titles({}, browseItems([], [], all))).toEqual([
      "20000",
      "first",
      "100",
      "last",
      "unknown",
    ]);
    expect(pageOf(all[0])).toBeUndefined();
  });

  it("keep their source and favourite once opened", () => {
    const file = scoreFile(WEB.id);
    const opened = entry("x", { kind: "score", fileName: file });
    expect(browseItems([opened], [], [WEB], new Set([file]))).toMatchObject([
      { source: "gmajor", favourite: true, catalogue: { id: WEB.id } },
    ]);
  });
});

describe("scores people upload", () => {
  const upload = (id: string, change: Partial<UploadedPiece> = {}): UploadedPiece => ({
    id,
    source: "upload",
    title: `Upload ${id}`,
    composer: "",
    arranger: "",
    level: 1,
    bars: 8,
    seconds: 20,
    genres: [],
    ...change,
  });

  it("are the learner's own until everyone can see them", () => {
    const items = browseItems([], [], [upload("a"), upload("b", { public: true })]);
    expect(items.map(({ source }) => source)).toEqual(["own", "shared"]);
    expect(pageOf(upload("a"))).toBeUndefined();
  });

  it("are shown as from the site they link to, and stay the learner's own", () => {
    const page = "https://musescore.com/user/1/scores/2";
    const [linked, plain] = browseItems([], [], [upload("a", { page }), upload("b")]);
    expect(sourceNameOf(linked)).toBe("MuseScore");
    expect(linked.source).toBe("own");
    expect(pageOf(linked.catalogue!)).toBe(page);
    expect(isOpenLicence(linked.catalogue!)).toBe(false);
    expect(sourceNameOf(plain)).toBe("Added by you");
    expect(siteOf("https://www.example.org/a")).toBe("example.org");
    expect(siteOf("https://notmusescore.com/a")).toBe("notmusescore.com");
  });

  it("take a link as people type it, and nothing that is none", () => {
    expect(linkOf(" musescore.com/user/1/scores/2 ")).toBe("https://musescore.com/user/1/scores/2");
    expect(linkOf("http://example.org/a?b=1")).toBe("http://example.org/a?b=1");
    for (const none of ["", "my friend", "friend", "javascript:alert(1)", "https://"])
      expect(linkOf(none)).toBe("");
  });

  it("only count as openly licensed when MuseScore says so and nothing speaks against it", () => {
    const open = [piece("1"), piece("2", { conflict: true }), piece("3", { check: true })];
    expect([...open, WEB, upload("a")].map(isOpenLicence)).toEqual([
      true,
      false,
      false,
      false,
      false,
    ]);
  });
});

describe("pieces from when the catalogue was a folder", () => {
  it("find their score, with progress and favourite", () => {
    const file = "/catalogue/scores/7.mxl";
    const moved = piece("abc", { origin: "7" });
    expect(oldFile(moved)).toBe(file);
    const opened = entry("x", { kind: "pdmx", fileName: file }, { progress: 0.5 });
    expect(browseItems([opened], [], [moved], new Set([file]))).toMatchObject([
      { favourite: true, entry: { progress: 0.5 }, catalogue: { id: "abc" } },
    ]);
  });

  it("know a score by its address", () => {
    expect(scoreIdOf(scoreFile("abc"))).toBe("abc");
    expect(scoreIdOf("/catalogue/scores/7.mxl")).toBeNull();
  });
});

describe("favourites", () => {
  it("stay with a piece from the app when it is opened", () => {
    const [closed] = browseItems([], [], [CATALOGUE[0]]);
    const file = scoreFile("1");
    expect(favouriteKey(closed)).toBe(file);
    const opened = entry("a", { kind: "score", fileName: file });
    for (const catalogue of [CATALOGUE, []])
      expect(browseItems([opened], [], catalogue, new Set([file]))[0].favourite).toBe(true);
    const starter = entry("b", { kind: "starter", fileName: STARTERS[0].file });
    expect(browseItems([starter], STARTERS, [], new Set([STARTERS[0].file]))[0].favourite).toBe(
      true,
    );
  });

  it("tell two files of the same name apart", () => {
    const own = ["a", "b"].map((id) => entry(id, { kind: "musicxml", fileName: "song.xml" }));
    expect(browseItems(own, [], [], new Set(["b"])).map((item) => item.favourite)).toEqual([
      false,
      true,
    ]);
  });

  it("can be the only ones shown", () => {
    const items = browseItems([], [], CATALOGUE, new Set([scoreFile("3")]));
    expect(titles({ favourites: true }, items)).toEqual(["Episode"]);
    expect(isFiltered({ ...NO_FILTERS, favourites: true })).toBe(true);
  });
});

describe("searching", () => {
  it("does not mind accents, capitals or word order", () => {
    expect(titles({ text: "elise FUR" })).toEqual(["Für Elise"]);
    expect(titles({ text: "dvorak" })).toEqual(["Humoresque"]);
  });

  it("finds words from their beginning", () => {
    expect(titles({ text: "ode" })).toEqual(["Ode"]);
    expect(titles({ text: "epi" })).toEqual(["Episode"]);
  });

  it("combines with the filters", () => {
    expect(titles({ text: "ode", genre: "pop", level: 4 })).toEqual(["Ode"]);
    expect(titles({ text: "ode", level: 1 })).toEqual([]);
  });
});

describe("filters", () => {
  it("keeps licence conflicts apart from copyright to check", () => {
    expect(titles({ rights: "conflict" })).toEqual(["Ode"]);
    expect(titles({ rights: "check" })).toEqual(["Episode"]);
    expect(titles({ rights: "clear" })).toEqual(["Humoresque", "Für Elise"]);
  });

  it("knows where a piece came from", () => {
    const items = browseItems([], STARTERS, CATALOGUE);
    expect(titles({ source: "built-in" }, items)).toHaveLength(STARTERS.length);
    expect(titles({ source: "pdmx" }, items)).toHaveLength(4);
    expect(titles({ source: "own" }, items)).toEqual([]);
  });

  it("does not count the order as a filter", () => {
    expect(isFiltered({ ...NO_FILTERS, sort: "title", text: "  " })).toBe(false);
    expect(isFiltered({ ...NO_FILTERS, level: 1 })).toBe(true);
  });

  it("finds a kind of music by its title, a composer, and what a row of the page has", () => {
    const items = browseItems(
      [],
      [],
      [
        piece("1", { title: "Moonlight Sonata", composer: "Ludwig van Beethoven", seconds: 300 }),
        piece("2", { title: "Sonatina", composer: "Muzio Clementi", seconds: 59 }),
        piece("3", { title: "Waltz", composer: "Ludwig van Beethoven", seconds: 60 }),
      ],
    );
    expect(titles({ kind: "sonatas" }, items)).toEqual(["Moonlight Sonata", "Sonatina"]);
    expect(titles({ kind: "night" }, items)).toEqual(["Moonlight Sonata"]);
    expect(titles({ composer: "Ludwig van Beethoven", kind: "dances" }, items)).toEqual(["Waltz"]);
    expect(titles({ row: "short" }, items)).toEqual(["Sonatina"]);
  });
});

describe("order", () => {
  it.each([
    ["popular", "Episode"],
    ["views", "Episode"],
    ["hardest", "Ode"],
    ["shortest", "Humoresque"],
    ["title", "Episode"],
  ] as const)("%s starts with %s", (sort, first) => {
    expect(titles({ sort })[0]).toBe(first);
  });

  it("trusts many good votes over a few perfect ones", () => {
    const items = browseItems(
      [],
      [],
      [
        piece("few", { title: "Few", rating: 5, ratings: 2 }),
        piece("many", { title: "Many", rating: 4.8, ratings: 3000 }),
      ],
    );
    expect(titles({ sort: "rating" }, items)).toEqual(["Many", "Few"]);
  });
});

describe("loading", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks for private scores only when someone is signed in, and reports a failure", async () => {
    vi.stubGlobal("fetch", async (url: string) => Response.json([url]));
    expect(await loadCatalogue(false)).toEqual(["/api/catalogue"]);
    expect(await loadCatalogue(true)).toEqual(["/api/catalogue", "/api/scores"]);
    vi.stubGlobal("fetch", async () => new Response("", { status: 500 }));
    await expect(loadCatalogue(false)).rejects.toThrow("500");
  });
});

describe("names in PDMX", () => {
  it("repairs text that was read in the wrong encoding and leaves the rest", () => {
    const broken = (text: string) => Buffer.from(text, "utf8").toString("latin1");
    for (const text of ["Frédéric", "周杰伦", "Đường", "Ode"]) {
      expect(repair(broken(text))).toBe(text);
      expect(repair(text)).toBe(text);
    }
    expect(repair("Itâ€™s")).toBe("It’s");
  });

  it("drops what a title need not say", () => {
    expect(titleOf("Chopin Ballad No. 3 (Piano solo)")).toBe("Chopin Ballad No. 3");
    expect(titleOf("White Christmas - piano")).toBe("White Christmas");
    expect(titleOf("Concerto for Piano")).toBe("Concerto for Piano");
  });

  it.each([
    ["Clocks – Coldplay", "Coldplay", false, "Clocks"],
    ["Falling by Harry Styles", "Harry Styles", false, "Falling"],
    ["Beethoven Symphony No. 5", "Ludwig van Beethoven", true, "Symphony No. 5"],
    ["Beethoven Virus", "Ludwig van Beethoven", false, "Beethoven Virus"],
    ["Maple Leaf Rag (Scott Joplin)", "Scott Joplin", true, "Maple Leaf Rag"],
    [
      "Mozart - Sonata No. 16 - Allegro",
      "Wolfgang Amadeus Mozart",
      true,
      "Sonata No. 16 - Allegro",
    ],
    ["J.S. Bach: Minuet", "Johann Sebastian Bach", true, "Minuet"],
    ["Coldplay", "Coldplay", false, "Coldplay"],
    ["Greensleeves", "", false, "Greensleeves"],
  ])("%s by %s", (title, composer, old, short) => {
    expect(withoutComposer(title, composer, old)).toBe(short);
  });

  it("finds the composer", () => {
    expect(composerOf("Misc Traditional", "arr. me")).toBe("Traditional");
    expect(composerOf("Misc Cartoons", "Composed by Joe Hisaishi\narr. me")).toBe("Joe Hisaishi");
    expect(composerOf("", "Arr. LoisCovers")).toBe("");
  });

  it("only calls old music clear", () => {
    expect(isOldMusic("Frédéric Chopin", "Nocturne Op. 9")).toBe(true);
    expect(isOldMusic("Frédéric Chopin", "Mariage d'Amour")).toBe(false);
    expect(isOldMusic("Sergei Rachmaninoff", "Prelude")).toBe(false);
    expect(isOldMusic("Coldplay", "Clocks")).toBe(false);
  });
});

import { readFileSync } from "node:fs";
import type { MuseScorePiece, WebPiece } from "../lib/library/catalogue";
import { expect, PUBLIC_SCORES, test } from "./piano";

const piece = (id: string, change: Partial<MuseScorePiece>): MuseScorePiece => ({
  id,
  origin: id,
  public: true,
  cover: true,
  source: "pdmx",
  title: `Study ${id}`,
  composer: "Carl Czerny",
  arranger: "someone",
  user: 7,
  level: 2,
  bars: 16,
  seconds: 40,
  views: 1000 + Number(id),
  favourites: Number(id),
  rating: 4.5,
  ratings: 12,
  genres: ["classical"],
  year: 2019,
  licence: "cc0",
  ...change,
});

const EASY: WebPiece = {
  id: "gmajor-4ScarboroughFair",
  public: true,
  cover: true,
  source: "gmajor",
  title: "Scarborough Fair",
  composer: "Traditional",
  arranger: "Gilbert DeBenedetti",
  level: 1,
  bars: 20,
  seconds: 50,
  genres: [],
  page: "https://gmajormusictheory.org/scarborough.html",
  licence: "manual-check",
};

const PIECES = [
  piece("900001", {
    title: "Clair de lune",
    composer: "Claude Debussy",
    level: 4,
    views: 250_000,
    favourites: 12_345,
  }),
  piece("900002", {
    title: "Modern song",
    composer: "Some Band",
    genres: ["pop"],
    views: 20_000,
    favourites: 9000,
    conflict: true,
    check: true,
  }),
  EASY,
  ...Array.from({ length: 89 }, (_, i) => piece(String(i + 1), {})),
];

test.beforeEach(async ({ page }) => {
  await page.route(PUBLIC_SCORES, (route) => route.fulfill({ json: PIECES }));
  await page.route("**/api/scores/*/cover", (route) =>
    route.fulfill({ path: "public/starters/covers/ode-to-joy.svg" }),
  );
  await page.route("**/api/scores/*/file", (route) =>
    route.fulfill({ body: readFileSync("public/starters/ode-to-joy.musicxml") }),
  );
  await page.goto("/");
  await expect(page.getByText("100 pieces")).toBeVisible();
});

test("search, filters and order narrow thousands of pieces down", async ({ page }) => {
  const shelf = page.getByRole("region", { name: "Choose a piece" });
  const cards = shelf.getByRole("listitem");
  // More cards come only as the end gets near.
  await expect(cards).toHaveCount(60);
  await cards.last().scrollIntoViewIfNeeded();
  await expect(cards).toHaveCount(100);

  await shelf.getByRole("combobox", { name: "Source" }).selectOption("pdmx");
  await expect(cards.first()).toContainText("Clair de lune");
  await expect(cards.first()).toContainText("12K");
  await shelf.getByRole("combobox", { name: "Sort by" }).selectOption("views");
  await expect(cards.first()).toContainText("250K");
  await shelf.getByRole("combobox", { name: "Licence" }).selectOption("conflict");
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("Modern song");

  await shelf.getByRole("searchbox").fill("debussy");
  await expect(shelf.getByText("Nothing found")).toBeVisible();
  await shelf.getByRole("button", { name: "Clear" }).click();
  await expect(shelf.getByText("100 pieces")).toBeVisible();
  await expect(shelf.getByRole("combobox", { name: "Sort by" })).toHaveValue("views");
});

test("a catalogue piece shows its numbers, opens, and keeps its name", async ({ page }) => {
  const shelf = page.getByRole("region", { name: "Choose a piece" });
  await shelf.getByRole("searchbox").fill("modern");
  await shelf.getByRole("button", { name: "About Modern song" }).click();
  const about = page.getByRole("dialog", { name: "Modern song" });
  await expect(about).toContainText("9,000");
  await expect(about).toContainText("may be protected");
  await expect(about.getByRole("link", { name: "Open on MuseScore" })).toHaveAttribute(
    "href",
    "https://musescore.com/user/7/scores/900002",
  );
  await about.getByRole("button", { name: "Start learning" }).click();
  await page.waitForURL(/\/practice\//);
  await expect(page.getByText("Modern song")).toBeVisible();

  // The search is still there, and the piece is now one of the learner's.
  await page.getByRole("link", { name: "Your pieces" }).click();
  await expect(shelf.getByRole("searchbox")).toHaveValue("modern");
  await expect(shelf.getByRole("link", { name: "Modern song" })).toBeVisible();
  await expect(shelf.getByText("1 piece")).toBeVisible();
  await shelf.getByRole("button", { name: "Clear" }).click();
  await expect(shelf.getByText("99 pieces")).toBeVisible();
  await expect(page.getByRole("region", { name: "In progress" })).toContainText("Modern song");
});

test("a piece from a site for beginners says so, and that its licence needs a check", async ({
  page,
}) => {
  const shelf = page.getByRole("region", { name: "Choose a piece" });
  const cards = shelf.getByRole("listitem");
  await shelf.getByRole("combobox", { name: "Licence" }).selectOption("Needs manual check");
  await expect(cards).toHaveCount(1);
  await shelf.getByRole("combobox", { name: "Source" }).selectOption("G Major Music Theory");
  const label = cards.first().getByText("G Major Music Theory");
  // Without pointing at the card.
  await expect(label).toHaveCSS("opacity", "1");
  await shelf.getByRole("button", { name: "About Scarborough Fair" }).click();
  const about = page.getByRole("dialog", { name: "Scarborough Fair" });
  await expect(about).toContainText("The licence needs a manual check");
  await expect(about).toContainText("G Major Music Theory");
  await expect(about).toContainText("Gilbert DeBenedetti");
  await expect(about).not.toContainText("Views");
  await expect(about.getByRole("link", { name: "Open original" })).toHaveAttribute(
    "href",
    EASY.page!,
  );
  await about.getByRole("button", { name: "Start learning" }).click();
  await page.waitForURL(/\/practice\//);
  await page.getByRole("link", { name: "Your pieces" }).click();
  // Now the learner's own copy, and still from there.
  await expect(shelf.getByRole("combobox", { name: "Source" })).toHaveValue("gmajor");
  await expect(cards.getByRole("link", { name: "Scarborough Fair" })).toBeVisible();
});

test("a preview plays the piece and leaves the library alone", async ({ page }) => {
  await page.evaluate(() => {
    // oxlint-disable-next-line typescript/unbound-method
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      document.body.dataset.sounds = String(Number(document.body.dataset.sounds ?? 0) + 1);
      start.apply(this, args);
    };
  });
  const sounds = () => page.evaluate(() => Number(document.body.dataset.sounds ?? 0));
  const shelf = page.getByRole("region", { name: "Choose a piece" });
  await shelf.getByRole("searchbox").fill("modern");
  await shelf.getByRole("button", { name: "Preview Modern song" }).click();
  const preview = page.getByRole("dialog", { name: "Modern song" });
  await expect(preview.getByRole("button", { name: "Pause" })).toBeVisible();
  await expect(preview.locator("svg .note").first()).toBeVisible();
  await expect.poll(sounds).toBeGreaterThan(2);

  await page.keyboard.press("Space");
  await expect(preview.getByRole("button", { name: "Play" })).toBeVisible();
  await preview.getByRole("slider", { name: "Position" }).fill("5");
  await expect(preview).toContainText("0:05 /");
  await preview.getByRole("button", { name: "Play" }).click();
  await expect(preview).toContainText("0:06 /");

  await page.keyboard.press("Escape");
  await expect(preview).toBeHidden();
  const before = await sounds();
  await page.waitForTimeout(1200);
  expect(await sounds()).toBe(before);
  await expect(page.getByRole("region", { name: "In progress" })).toHaveCount(0);

  await shelf.getByRole("button", { name: "Preview Modern song" }).click();
  await preview.getByRole("button", { name: "Start learning" }).click();
  await page.waitForURL(/\/practice\//);
});

test("favourites are kept, also once the piece is opened", async ({ page }) => {
  const shelf = page.getByRole("region", { name: "Choose a piece" });
  const cards = shelf.getByRole("listitem");
  const only = shelf.getByRole("button", { name: "Favourites", exact: true });
  await only.click();
  await expect(shelf.getByText("No favourites yet")).toBeVisible();
  await only.click();

  await shelf.getByRole("searchbox").fill("modern");
  await cards.first().hover();
  await cards.first().getByRole("button", { name: "Add to favourites" }).click();
  await page.mouse.move(0, 0);
  await expect(cards.first().getByRole("button", { name: "Remove from favourites" })).toBeVisible();

  await page.reload();
  await expect(shelf.getByText("1 piece")).toBeVisible();
  await shelf.getByRole("button", { name: "Clear" }).click();
  await expect(shelf.getByText("100 pieces")).toBeVisible();
  await only.click();
  await expect(cards).toHaveCount(1);
  await shelf.getByRole("button", { name: "Modern song", exact: true }).click();
  await page.waitForURL(/\/practice\//);
  await page.getByRole("link", { name: "Your pieces" }).click();
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("Modern song");

  await cards.first().hover();
  await cards.first().getByRole("button", { name: "Remove from favourites" }).click();
  await expect(shelf.getByText("No favourites yet")).toBeVisible();
});

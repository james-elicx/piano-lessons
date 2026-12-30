import { readFileSync } from "node:fs";
import type { MuseScorePiece, WebPiece } from "../lib/library/catalogue";
import { expect, filterBy, listOf, PUBLIC_SCORES, search, test } from "./piano";

const piece = (id: string, change: Partial<MuseScorePiece>): MuseScorePiece => ({
  id,
  origin: id,
  public: true,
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
  await page.route("**/api/scores/*/cover*", (route) =>
    route.fulfill({ path: "public/starters/covers/ode-to-joy.svg" }),
  );
  await page.route("**/api/scores/*/file", (route) =>
    route.fulfill({ body: readFileSync("public/starters/ode-to-joy.musicxml") }),
  );
  await page.goto("/");
  await expect(page.getByText("100 pieces")).toBeVisible();
});

test("search, filters and order narrow thousands of pieces down", async ({ page }) => {
  const shelf = listOf(page);
  const cards = shelf.getByRole("listitem");
  // More cards come only as the end gets near.
  await page.getByRole("combobox", { name: "Sort by" }).selectOption("title");
  // The rows are gone, so these are not the cards that were below them.
  await expect(page.getByRole("region", { name: "Under a minute" })).toHaveCount(0);
  await expect(cards).toHaveCount(60);
  await cards.last().scrollIntoViewIfNeeded();
  await expect(cards).toHaveCount(100);
  await page.getByRole("combobox", { name: "Sort by" }).selectOption("popular");

  // Only what is there, with how many.
  await page.getByRole("button", { name: "More filters" }).click();
  const options = (name: string) => page.getByRole("combobox", { name }).getByRole("option");
  await expect(options("Source")).toHaveText([
    "All sources",
    "Built in (8)",
    "MuseScore (PDMX) (91)",
    "G Major Music Theory (1)",
  ]);
  await page.screenshot({ path: "test-results/filters.png" });
  await page.keyboard.press("Escape");
  await filterBy(page, "Source", "pdmx");
  await expect(cards.first()).toContainText("Clair de lune");
  await page.getByRole("combobox", { name: "Sort by" }).selectOption("views");
  await expect(cards.first()).toContainText("250K");
  await filterBy(page, "Licence", "conflict");
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("Modern song");

  await search(page).fill("debussy");
  await expect(shelf.getByText("Nothing found")).toBeVisible();
  await shelf.getByRole("button", { name: "Clear" }).click();
  await expect(shelf.getByText("100 pieces")).toBeVisible();
  // Back to the rows, which have an order of their own.
  await expect(page.getByRole("combobox", { name: "Sort by" })).toHaveValue("popular");
  await expect(page.getByRole("region", { name: "Under a minute" })).toBeVisible();
});

test("a catalogue piece shows its numbers, opens, and keeps its name", async ({ page }) => {
  const shelf = listOf(page);
  await search(page).fill("modern");
  await shelf.getByRole("button", { name: "More actions for Modern song" }).click();
  await page.getByRole("menuitem", { name: "About" }).click();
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
  await expect(search(page)).toHaveValue("modern");
  await expect(shelf.getByRole("link", { name: "Modern song" })).toBeVisible();
  await expect(shelf.getByText("1 piece")).toBeVisible();
  await shelf.getByRole("button", { name: "Clear" }).click();
  await expect(shelf.getByText("100 pieces")).toBeVisible();
  await expect(page.getByRole("region", { name: "In progress" })).toContainText("Modern song");
});

test("a piece from a site for beginners says so, and that its licence needs a check", async ({
  page,
}) => {
  const shelf = listOf(page);
  const cards = shelf.getByRole("listitem");
  await filterBy(page, "Licence", "manual");
  await expect(cards).toHaveCount(1);
  await filterBy(page, "Source", "gmajor");
  await shelf.getByRole("button", { name: "More actions for Scarborough Fair" }).click();
  await page.getByRole("menuitem", { name: "About" }).click();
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
  await page.getByRole("button", { name: "More filters, 2 on" }).click();
  await expect(page.getByRole("combobox", { name: "Source" })).toHaveValue("gmajor");
  await page.keyboard.press("Escape");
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
  const shelf = listOf(page);
  await search(page).fill("modern");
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

test("favourites are the first row, and stay there once the piece is opened", async ({ page }) => {
  const shelf = listOf(page);
  const cards = shelf.getByRole("listitem");
  const favourites = page.getByRole("region", { name: "Favourites" });
  const only = page.getByRole("button", { name: /^Favourites/ });
  await only.click();
  await expect(shelf.getByText("No favourites yet")).toBeVisible();
  await only.click();
  await expect(favourites).toHaveCount(0);

  // What was clicked stays where it is, although a row appears above it.
  const card = page
    .getByRole("region", { name: "Tunes you already know" })
    .getByRole("listitem")
    .filter({ hasText: "Canon in D" });
  const heart = card.getByRole("button", { name: /favourites/ });
  const before = (await heart.boundingBox())!.y;
  await heart.click();
  await expect(favourites).toContainText("Canon in D");
  expect(Math.abs((await heart.boundingBox())!.y - before)).toBeLessThan(2);

  await search(page).fill("modern");
  await cards.first().getByRole("button", { name: "Add to favourites" }).click();
  await expect(cards.first().getByRole("button", { name: "Remove from favourites" })).toBeVisible();
  await page.reload();
  await expect(shelf.getByText("1 piece")).toBeVisible();
  await shelf.getByRole("button", { name: "Clear" }).click();
  // The latest first, before every other row.
  await expect(page.locator("main section:has(h2[id^=row-])").first()).toContainText("Favourites");
  await expect(favourites.getByRole("listitem")).toHaveText([/Modern song/, /Canon in D/]);

  await favourites.getByRole("button", { name: "Modern song", exact: true }).click();
  await page.waitForURL(/\/practice\//);
  await page.getByRole("link", { name: "Your pieces" }).click();
  await expect(favourites.getByRole("link", { name: "Modern song" })).toBeVisible();
  for (const name of [/Modern song/, /Canon in D/])
    await favourites
      .getByRole("listitem")
      .filter({ hasText: name })
      .getByRole("button", { name: "Remove from favourites" })
      .click();
  await expect(favourites).toHaveCount(0);
});

test("rows scroll sideways, and See all can be left with Back", async ({ page }) => {
  const row = page.getByRole("region", { name: "Under a minute" });
  const list = row.getByRole("list");
  const at = () => list.evaluate((element) => element.scrollLeft);
  const [back, on] = ["Earlier in", "More in"].map((name) =>
    row.getByRole("button", { name: `${name} Under a minute` }),
  );
  await expect(back).toBeDisabled();
  await on.click();
  await expect.poll(at).toBeGreaterThan(400);
  await expect(back).toBeEnabled();
  while (await on.isEnabled()) {
    const before = await at();
    await on.click();
    await expect.poll(at).toBeGreaterThan(before);
    await page.waitForTimeout(500);
  }
  // Its lower part can be below the window.
  await expect(row.getByRole("listitem").last()).toBeInViewport({ ratio: 0.5 });

  await row.getByRole("button", { name: /^See all/ }).click();
  await expect(page.getByRole("heading", { name: "Under a minute" })).toHaveCount(1);
  await expect(page.getByRole("region", { name: "Good first pieces" })).toHaveCount(0);
  await page.getByRole("button", { name: /^Beginner/ }).click();
  await expect(page.getByRole("heading", { name: "Beginner" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Under a minute" })).toBeVisible();
  await page.goBack();
  await expect(row).toBeVisible();
  await expect(page).toHaveURL("/");
});

test("the side has levels, kinds and composers, which go together", async ({ page }) => {
  const side = page.getByRole("navigation", { name: "Browse" });
  const shelf = listOf(page);
  await side.getByRole("button", { name: /^Studies/ }).click();
  await expect(shelf.getByRole("heading")).toHaveText(["Studies", ...Array(60).fill(/./)]);
  await side.getByRole("button", { name: /^First steps/ }).click();
  await expect(shelf.getByText("1 piece")).toBeVisible();
  // At this level nobody wrote waltzes, and the number is what a click shows.
  await expect(side.getByRole("button", { name: /^Studies/ })).toHaveText("Studies1");
  await expect(side.getByRole("button", { name: /Czerny/ })).toHaveCount(0);
  await expect(shelf).toContainText("C major warm-up");
  // Another composer instead of the kind, at the same level.
  await side.getByRole("button", { name: /Beethoven/ }).click();
  await expect(shelf.getByRole("listitem")).toContainText("Ode to Joy");
  await side.getByRole("button", { name: /^All pieces/ }).click();
  await expect(page.getByRole("region", { name: "Under a minute" })).toBeVisible();
});

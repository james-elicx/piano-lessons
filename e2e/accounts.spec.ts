import { randomUUID } from "node:crypto";
import type { Browser, Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { odeToJoy } from "../lib/dev/fixture";
import { packScore } from "../lib/library/packed";
import type { ScoreInfo } from "../lib/library/score-info";
import { addMusic, ADMIN, expect, openStarter, PUBLIC_SCORES, signIn, test } from "./piano";

const shelfOf = (page: Page) => page.getByRole("region", { name: "Choose a piece" });

/** The shelf is drawn in the browser, so once it is there the buttons work. */
async function openHome(page: Page) {
  await page.goto("/");
  await expect(shelfOf(page).getByRole("listitem").first()).toBeVisible();
}

/** A title nobody else has: what tests upload stays there for the next run. */
const unique = (name: string) => `${name} ${randomUUID().slice(0, 8)}`;

/** The music has to be new as well, or it is recognised as an earlier upload. */
const music = (title: string) =>
  odeToJoy().musicxml.replace(/<work-title>[^<]*/, `<work-title>${title}`);
const plain = (title: string) => ({
  name: `${title}.musicxml`,
  mimeType: "text/xml",
  buffer: Buffer.from(music(title)),
});

const packed = (title: string, change: { conflict?: true } = {}) => ({
  name: `${title}.mxl`,
  mimeType: "application/octet-stream",
  buffer: Buffer.from(
    packScore(
      zipSync({
        "META-INF/container.xml": strToU8(
          '<container><rootfiles><rootfile full-path="score.xml"/></rootfiles></container>',
        ),
        "score.xml": strToU8(music(title)),
      }),
      {
        title,
        composer: "Ludwig van Beethoven",
        info: {
          source: "pdmx",
          origin: "1",
          arranger: "Ann",
          user: 7,
          level: 1,
          bars: 8,
          seconds: 20,
          views: 1234,
          favourites: 5,
          rating: 4.5,
          ratings: 3,
          genres: [],
          year: 2019,
          licence: "cc0",
          ...change,
        } satisfies ScoreInfo,
        cover: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="4"/>',
      },
    ),
  ),
});

/** Somebody else, on another computer, who sees the real list of public scores. */
async function visitor(browser: Browser, email?: string) {
  const page = await (await browser.newContext()).newPage();
  if (email) await signIn(page, email);
  await openHome(page);
  return page;
}

async function finds(page: Page, title: string, count: number) {
  await page.reload();
  await shelfOf(page).getByRole("searchbox").fill(title);
  await expect(shelfOf(page).getByRole("listitem")).toHaveCount(count);
}

test("a guest makes an account to add music, and only they can see it", async ({
  page,
  browser,
}) => {
  await openHome(page);
  await page.getByRole("button", { name: "Add sheet music" }).click();
  const signing = page.getByRole("dialog", { name: "Sign in" });
  await expect(signing).toContainText("only you can see it");
  await signing.getByRole("button", { name: "Create an account" }).click();
  const making = page.getByRole("dialog", { name: "Create an account" });
  const email = `${randomUUID()}@example.test`;
  await making.getByLabel("Email").fill(email);
  await making.getByLabel("Password").fill("only-for-tests");
  await page.screenshot({ path: "test-results/create-account.png" });
  await making.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("button", { name: "Account", exact: true })).toBeVisible();
  await expect(shelfOf(page).getByRole("listitem").first()).toBeVisible();

  const title = unique("Mine");
  await addMusic(page, plain(title));
  await expect(page.getByRole("dialog")).toContainText(title);
  await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
  await finds(page, title, 1);
  await expect(shelfOf(page).getByRole("listitem")).toContainText("Added by you");

  await finds(await visitor(browser), title, 0);
  await finds(await visitor(browser, `${randomUUID()}@example.test`), title, 0);
  await finds(await visitor(browser, email), title, 1);

  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await finds(page, title, 0);
});

test("a wrong password says so", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await openHome(page);
  await page.getByRole("button", { name: "Sign in" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Email").fill("nobody@example.test");
  await dialog.getByLabel("Password").fill("not-the-password");
  await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("is not right");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("progress, favourites and settings follow the account", async ({ page, browser }) => {
  const email = await signIn(page);
  await openStarter(page, /ode to joy/i);
  await openHome(page);
  const started = page.getByRole("region", { name: "In progress" });
  await expect(started.getByRole("link", { name: "Ode to Joy" })).toBeVisible();
  const card = shelfOf(page).getByRole("listitem").filter({ hasText: "Canon in D" });
  await card.hover();
  await card.getByRole("button", { name: "Add to favourites" }).click();
  await expect(card.getByRole("button", { name: "Remove from favourites" })).toBeVisible();

  const other = await visitor(browser, email);
  await expect(
    other.getByRole("region", { name: "In progress" }).getByRole("link", { name: "Ode to Joy" }),
  ).toBeVisible();
  await shelfOf(other).getByRole("button", { name: "Favourites", exact: true }).click();
  await expect(shelfOf(other).getByRole("listitem")).toHaveCount(1);
  await expect(shelfOf(other).getByRole("listitem")).toContainText("Canon in D");

  const mine = other.getByRole("region", { name: "In progress" });
  await shelfOf(other).getByRole("button", { name: "Favourites", exact: true }).click();
  await mine.getByRole("listitem").hover();
  await mine.getByRole("button", { name: /More actions/ }).click();
  await other.getByRole("menuitem", { name: "Clear progress" }).click();
  await expect(mine).toHaveCount(0);
  await other.getByRole("button", { name: "Undo" }).click();
  await expect(mine.getByRole("link", { name: "Ode to Joy" })).toBeVisible();
});

test("what a guest did can be taken along", async ({ page }) => {
  await openStarter(page, /ode to joy/i);
  await signIn(page);
  await openHome(page);
  await expect(page.getByRole("region", { name: "In progress" })).toHaveCount(0);
  await page.screenshot({ path: "test-results/take-along.png" });
  await page.getByRole("button", { name: "Add to my account" }).click();
  await expect(
    page.getByRole("region", { name: "In progress" }).getByRole("link", { name: "Ode to Joy" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Add to my account" })).toHaveCount(0);
});

test("an admin decides what everyone can see", async ({ page, browser }) => {
  await page.unroute(PUBLIC_SCORES);
  await signIn(page, ADMIN);
  await openHome(page);
  const [open, doubtful] = [unique("Open"), unique("Doubtful")];
  await page.getByRole("button", { name: "Add sheet music" }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .locator("input[type=file]")
    .setInputFiles([packed(open), packed(doubtful, { conflict: true })]);
  await expect(dialog.getByRole("combobox")).toHaveValue("open");
  await page.screenshot({ path: "test-results/who-can-see.png" });
  await dialog.getByRole("button", { name: "Upload" }).click();
  await expect(dialog.getByRole("listitem").filter({ hasText: open })).toContainText("everyone");
  await expect(dialog.getByRole("listitem").filter({ hasText: doubtful })).not.toContainText(
    "everyone",
  );
  await dialog.getByRole("button", { name: "Done" }).click();

  const guest = await visitor(browser);
  await finds(guest, open, 1);
  await expect(shelfOf(guest).getByRole("listitem")).toContainText("MuseScore");
  await finds(guest, doubtful, 0);

  // By hand, both ways.
  const act = async (title: string, action: string) => {
    await finds(page, title, 1);
    await shelfOf(page).getByRole("listitem").hover();
    await shelfOf(page)
      .getByRole("button", { name: /More actions/ })
      .click();
    await page.getByRole("menuitem", { name: action, exact: true }).click();
  };
  await act(open, "Make private");
  await expect(page.getByText(`Only you can see ${open} now`).first()).toBeVisible();
  await finds(guest, open, 0);
  await act(doubtful, "Make public");
  await expect(page.getByText(`Everyone can see ${doubtful} now`).first()).toBeVisible();
  await finds(guest, doubtful, 1);

  // A guest can learn it, with progress in their own browser.
  await shelfOf(guest).getByRole("button", { name: doubtful, exact: true }).click();
  await guest.waitForURL(/\/practice\//);
  await expect(guest.locator("svg g.note").first()).toBeVisible();

  for (const title of [open, doubtful]) {
    await act(title, "Delete");
    await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
    await finds(page, title, 0);
  }
});

test("many files are counted, and not sent twice", async ({ page }) => {
  await signIn(page);
  await openHome(page);
  const files = Array.from({ length: 30 }, () => packed(unique("Many")));
  await page.getByRole("button", { name: "Add sheet music" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("input[type=file]").setInputFiles(files);
  await expect(dialog.getByText("30 files done")).toBeVisible();
  await expect(dialog.getByText("30 added")).toBeVisible();
  await page.screenshot({ path: "test-results/many-files.png" });
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(shelfOf(page).getByText("38 pieces")).toBeVisible();

  await page.getByRole("button", { name: "Add sheet music" }).click();
  await dialog.locator("input[type=file]").setInputFiles(files);
  await expect(dialog.getByText("0 added, 30 already there")).toBeVisible();
});

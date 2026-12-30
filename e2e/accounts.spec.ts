import { randomUUID } from "node:crypto";
import type { Browser, Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { odeToJoy } from "../lib/dev/fixture";
import { packScore } from "../lib/library/packed";
import type { ScoreInfo } from "../lib/library/score-info";
import {
  addMusic,
  ADMIN,
  expect,
  listOf,
  openHome,
  openStarter,
  PUBLIC_SCORES,
  search,
  signIn,
  test,
} from "./piano";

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

const packed = (
  title: string,
  { notes = title, ...change }: { conflict?: true; origin?: string; notes?: string } = {},
) => ({
  name: `${title}.mxl`,
  mimeType: "application/octet-stream",
  buffer: Buffer.from(
    packScore(
      zipSync({
        "META-INF/container.xml": strToU8(
          '<container><rootfiles><rootfile full-path="score.xml"/></rootfiles></container>',
        ),
        "score.xml": strToU8(music(notes)),
      }),
      {
        title,
        composer: "Ludwig van Beethoven",
        info: {
          source: "pdmx",
          // Each is a piece of its own, not a newer version of the one before.
          origin: title,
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
  await openHome(page, () => page.reload());
  await search(page).fill(title);
  // Not "Looking…": all of the list has been looked through.
  await expect(listOf(page).getByRole("status")).toHaveText(
    count === 1 ? "1 piece" : `${count} pieces`,
  );
  await expect(listOf(page).getByRole("listitem")).toHaveCount(count);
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
  // This loads the page again.
  await openHome(page, () => making.getByRole("button", { name: "Create account" }).click());
  await expect(page.getByRole("button", { name: "Account", exact: true })).toBeVisible();

  const title = unique("Mine");
  await addMusic(page, plain(title));
  await expect(page.getByRole("dialog")).toContainText(title);
  await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
  await finds(page, title, 1);
  await search(page).fill("");
  await expect(page.getByRole("region", { name: "Added by you" })).toContainText(title);
  const added = page.getByRole("button", { name: /^Added by you/ });
  await expect(added).toHaveText("Added by you1");
  await added.click();
  await expect(added).toHaveAttribute("aria-pressed", "true");
  await expect(listOf(page).getByRole("listitem")).toHaveCount(1);
  await page.screenshot({ path: "test-results/added-by-you.png" });
  // Another choice at the side takes its place.
  await page.getByRole("button", { name: /^Studies/ }).click();
  await expect(added).toHaveAttribute("aria-pressed", "false");
  await expect(listOf(page)).not.toContainText(title);
  await page.getByRole("button", { name: /^All pieces/ }).click();

  await finds(await visitor(browser), title, 0);
  await finds(await visitor(browser, `${randomUUID()}@example.test`), title, 0);
  await finds(await visitor(browser, email), title, 1);

  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await finds(page, title, 0);
  await search(page).fill("");
  await expect(added).toHaveCount(0);
});

test("all details of an own upload can be filled in", async ({ page }) => {
  await signIn(page);
  await openHome(page);
  const title = unique("Untitled");
  await addMusic(page, plain(title));
  await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
  const own = page.getByRole("region", { name: "Added by you" });
  const card = own.getByRole("listitem");
  await expect(card).toContainText("From: Added by you");
  const dialog = page.getByRole("dialog");
  const edit = async () => {
    await card.getByRole("button", { name: /More actions/ }).click();
    await page.getByRole("menuitem", { name: "Edit details" }).click();
  };

  await edit();
  await dialog.getByLabel("Title").fill(`${title} edited`);
  await dialog.getByLabel("Composer").fill("Joe Hisaishi");
  await dialog.getByLabel("Arranged by").fill("Ann");
  await dialog.getByRole("radio", { name: "Advanced" }).check();
  await dialog.getByRole("button", { name: "Soundtrack" }).click();
  await dialog.getByRole("button", { name: "R&B, funk & soul" }).click();
  const link = dialog.getByLabel("Link to where it is from");
  // A mistake is said, and nothing that was typed is lost.
  await link.fill("a friend");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("alert")).toContainText("not an address");
  await link.fill("musescore.com/user/1/scores/2");
  await expect(dialog).toContainText("Its source is shown as MuseScore.");
  await page.screenshot({ path: "test-results/edit-details.png" });
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);

  await openHome(page, () => page.reload());
  await expect(card).toContainText("From: MuseScore");
  await expect(card).toContainText(`${title} edited`);
  await expect(card).toContainText("Hisaishi");
  await expect(card).toContainText("Advanced");
  await card.getByRole("button", { name: /More actions/ }).click();
  await page.getByRole("menuitem", { name: "About" }).click();
  await expect(dialog).toContainText("Arranged byAnn");
  await expect(dialog).toContainText("GenreSoundtrack, R&B, funk & soul");
  await expect(dialog.getByRole("link", { name: "Open on MuseScore" })).toHaveAttribute(
    "href",
    "https://musescore.com/user/1/scores/2",
  );
  await page.keyboard.press("Escape");

  // What is there already is filled in, and can be taken away again.
  await edit();
  await expect(dialog.getByRole("radio", { name: "Advanced" })).toBeChecked();
  await dialog.getByRole("button", { name: "Soundtrack" }).click();
  await link.fill("");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(card).toContainText("From: Added by you");

  // Of a piece from a site only the names can be changed.
  const other = unique("From a site");
  await addMusic(page, packed(other));
  await expect(dialog).toContainText(other);
  const id = (await dialog.getByRole("link").first().getAttribute("href"))!.split("/").pop()!;
  const patch = (data: object) =>
    page.request.patch(`/api/scores/${id}`, { data, headers: { origin: "http://localhost:5274" } });
  expect((await patch({ level: 4 })).status()).toBe(400);
  expect((await patch({ title: `${other} renamed` })).ok()).toBe(true);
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
  const card = listOf(page).getByRole("listitem").filter({ hasText: "Canon in D" });
  await card.hover();
  await card.getByRole("button", { name: "Add to favourites" }).click();
  await expect(card.getByRole("button", { name: "Remove from favourites" })).toBeVisible();

  const other = await visitor(browser, email);
  await expect(
    other.getByRole("region", { name: "In progress" }).getByRole("link", { name: "Ode to Joy" }),
  ).toBeVisible();
  const favourites = other.getByRole("region", { name: "Favourites" });
  await expect(favourites.getByRole("listitem")).toHaveCount(1);
  await expect(favourites).toContainText("Canon in D");
  // Before every other row.
  await expect(other.locator("main section:has(h2[id^=row-])").first()).toContainText("Favourites");

  const mine = other.getByRole("region", { name: "In progress" });
  await mine.getByRole("button", { name: "More actions for Ode to Joy" }).click();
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
  // Nothing becomes public by accident.
  await expect(dialog.getByRole("combobox")).toHaveValue("me");
  await dialog.getByRole("combobox").selectOption("open");
  await page.screenshot({ path: "test-results/who-can-see.png" });
  await dialog.getByRole("button", { name: "Upload" }).click();
  await expect(dialog.getByRole("listitem").filter({ hasText: open })).toContainText("everyone");
  await expect(dialog.getByRole("listitem").filter({ hasText: doubtful })).not.toContainText(
    "everyone",
  );
  await dialog.getByRole("button", { name: "Done" }).click();

  const guest = await visitor(browser);
  await finds(guest, open, 1);
  await finds(guest, doubtful, 0);

  // By hand, both ways.
  const act = async (title: string, action: string) => {
    await finds(page, title, 1);
    await listOf(page)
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
  await listOf(guest).getByRole("button", { name: doubtful, exact: true }).click();
  await guest.waitForURL(/\/practice\//);
  await expect(guest.locator("svg g.note").first()).toBeVisible();

  for (const title of [open, doubtful]) {
    await act(title, "Delete");
    await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
    await finds(page, title, 0);
  }
});

test("a newer version takes the older one's place, with its progress and favourite", async ({
  page,
  browser,
}) => {
  await page.unroute(PUBLIC_SCORES);
  await signIn(page, ADMIN);
  await openHome(page);
  const title = unique("Version");
  const dialog = page.getByRole("dialog");
  const upload = async (file: ReturnType<typeof packed>, audience: string) => {
    await page.getByRole("button", { name: "Add sheet music" }).click();
    await dialog.locator("input[type=file]").setInputFiles(file);
    await dialog.getByRole("combobox").selectOption(audience);
    await dialog.getByRole("button", { name: "Upload" }).click();
  };
  const contents = (of: Page, id: string) =>
    of.evaluate(async (url) => {
      const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
      return Array.from(bytes).join();
    }, `/api/scores/${id}/file`);

  const first = packed(title);
  await upload(first, "everyone");
  const opening = dialog.getByRole("link", { name: "Start learning" });
  const id = (await opening.getAttribute("href"))!.replace("/practice/", "");
  await opening.click();
  await expect(page.locator("svg g.note").first()).toBeVisible();
  // A step that was passed, and the piece as a favourite.
  const step = { passes: 1, passed: true, bestAccuracy: 1, bestTiming: 1, lastPlayedAt: 5 };
  const headers = { origin: "http://localhost:5274" };
  const put = (url: string, data: object) => page.request.put(url, { data, headers });
  expect((await put(`/api/library/${id}`, { share: 0.5, steps: { "bars-0-3": step } })).ok()).toBe(
    true,
  );
  const key = `/api/scores/${id}/file`;
  expect((await put("/api/favourites", { key, on: true })).ok()).toBe(true);
  // The names were changed by hand, and stay.
  const named = `${title} by hand`;
  const patched = await page.request.patch(`/api/scores/${id}`, {
    data: { title: named },
    headers,
  });
  expect(patched.ok()).toBe(true);
  // Somebody else has the old one in their browser's cache.
  const guest = await visitor(browser);
  expect(await contents(guest, id)).toBe(Array.from(first.buffer).join());

  await openHome(page);
  const second = packed(title, { notes: `${title} again` });
  // Only asking for everyone changes who can see it, and it already was public.
  await upload(second, "me");
  await expect(dialog).toContainText("Updated to this version, everyone can see it");
  await page.screenshot({ path: "test-results/updated.png" });
  await expect(dialog.getByRole("link", { name: "Open" })).toHaveAttribute(
    "href",
    `/practice/${id}`,
  );
  await dialog.getByRole("button", { name: "Done" }).click();

  await finds(page, title, 1);
  await expect(listOf(page).getByRole("listitem")).toContainText(named);
  const progress = await (await page.request.get(`/api/library/${id}`)).json();
  expect(progress).toMatchObject({ steps: { "bars-0-3": { passed: true } } });
  expect(await (await page.request.get("/api/favourites")).json()).toContain(key);
  for (const who of [page, guest])
    expect(await contents(who, id)).toBe(Array.from(second.buffer).join());
  const cover = await listOf(page).getByRole("listitem").locator("img").getAttribute("src");
  expect((await page.request.get(cover!)).ok()).toBe(true);
  expect(cover).toMatch(/v=.*-[0-9a-f]{10}$/);

  // The same file again changes nothing, and somebody else's version is their own.
  await search(page).fill("");
  await upload(second, "me");
  await expect(dialog).toContainText("Already in your pieces");
  const other = await visitor(browser, `${randomUUID()}@example.test`);
  await addMusic(other, packed(title, { notes: `${title} of another` }));
  await expect(other.getByRole("dialog")).toContainText("Added");
  expect(await contents(guest, id)).toBe(Array.from(second.buffer).join());
  await page.request.delete(`/api/scores/${id}`, { headers });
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
  await expect(listOf(page).getByText("38 pieces")).toBeVisible();
  await expect(page.getByRole("button", { name: "See all 32 in Good first pieces" })).toBeVisible();

  await page.getByRole("button", { name: "Add sheet music" }).click();
  await dialog.locator("input[type=file]").setInputFiles(files);
  await expect(dialog.getByText("0 added, 30 already there")).toBeVisible();
});

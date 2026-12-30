import { randomUUID } from "node:crypto";
import { strToU8, zipSync } from "fflate";
import { odeToJoy } from "../lib/dev/fixture";
import { packScore } from "../lib/library/packed";
import { ADMIN, expect, openHome, openStarter, PUBLIC_SCORES, search, signIn, test } from "./piano";

/** What the page looks like in each frame from the very first one. */
declare global {
  interface Window {
    frames_: { shown: boolean; inProgress: boolean; search: string }[];
  }
}
const watchFrames = () => {
  window.frames_ = [];
  const look = () => {
    const list = document.querySelector("#library");
    if (list)
      window.frames_.push({
        shown: getComputedStyle(list).visibility === "visible",
        inProgress: document.querySelector("#in-progress") !== null,
        search: document.querySelector<HTMLInputElement>("input[type=search]")?.value ?? "",
      });
    requestAnimationFrame(look);
  };
  look();
};

test("public pieces are in the page itself, for guests and for people signed in", async ({
  page,
  browser,
}) => {
  await signIn(page, ADMIN);
  const title = `First ${randomUUID().slice(0, 8)}`;
  const xml = odeToJoy().musicxml.replace(/<work-title>[^<]*/, `<work-title>${title}`);
  const file = packScore(
    zipSync({
      "META-INF/container.xml": strToU8(
        '<container><rootfiles><rootfile full-path="score.xml"/></rootfiles></container>',
      ),
      "score.xml": strToU8(xml),
    }),
    {
      title,
      composer: "Ann",
      info: {
        source: "pdmx",
        // A piece of its own, not a newer version of the one from the last run.
        origin: title,
        arranger: "Ann",
        user: 7,
        level: 1,
        bars: 8,
        seconds: 124,
        views: 1,
        // Nothing is liked more, so it has to come first.
        favourites: Date.now(),
        rating: 4.5,
        ratings: 3,
        genres: [],
        year: 2019,
        licence: "cc0",
      },
      cover: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="4"/>',
    },
  );
  await openHome(page);
  await page.getByRole("button", { name: "Add sheet music" }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .locator("input[type=file]")
    .setInputFiles([
      { name: `${title}.mxl`, mimeType: "application/octet-stream", buffer: Buffer.from(file) },
    ]);
  await dialog.getByRole("combobox").selectOption("open");
  await dialog.getByRole("button", { name: "Upload" }).click();
  await expect(dialog.getByRole("listitem").filter({ hasText: title })).toContainText("everyone");

  for (const email of [undefined, `${randomUUID()}@example.test`]) {
    // No script runs here, so what is seen came with the page.
    const context = await browser.newContext({ javaScriptEnabled: false });
    const visitor = await context.newPage();
    if (email) await signIn(visitor, email);
    await visitor.goto("/");
    const card = visitor.getByRole("listitem").filter({ hasText: title });
    await expect(card).toHaveCount(1);
    await expect(card).toBeVisible();
    await expect(card).toContainText("2:04 · Ann");
    await context.close();
  }

  const { id } = (
    (await (await page.request.get("/api/catalogue")).json()) as { id: string; title: string }[]
  ).find((piece) => piece.title === title)!;
  const gone = await page.request.delete(`/api/scores/${id}`);
  expect(gone.ok()).toBe(true);
  expect(await (await page.request.get("/")).text()).not.toContain(title);
});

test("a guest who was here before never sees the list without their own pieces", async ({
  page,
}) => {
  await openStarter(page, /ode to joy/i);
  await page.addInitScript(watchFrames);
  await openHome(page);
  await expect(page.getByRole("region", { name: "In progress" })).toBeVisible();
  let shown = await page.evaluate(() => window.frames_.filter((frame) => frame.shown));
  expect(shown.length).toBeGreaterThan(0);
  expect(shown.filter((frame) => !frame.inProgress)).toEqual([]);

  // Nor without their search after a reload.
  await search(page).fill("canon");
  await expect(page.getByRole("status").filter({ hasText: /^1 piece$/ })).toBeVisible();
  await openHome(page, () => page.reload());
  await expect(page.getByRole("status").filter({ hasText: /^1 piece$/ })).toBeVisible();
  shown = await page.evaluate(() => window.frames_.filter((frame) => frame.shown));
  expect(shown.filter((frame) => frame.search !== "canon")).toEqual([]);
});

test("the list stays when the rest of it cannot be loaded", async ({ page }) => {
  await page.route(PUBLIC_SCORES, (route) => route.fulfill({ status: 500, body: "" }));
  await openHome(page);
  await expect(page.getByText("The catalogue could not be loaded.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Canon in D", exact: true }).first()).toBeVisible();
});

test("what is typed before the page has started is searched for", async ({ page }) => {
  let start = () => {};
  const started = new Promise<void>((resolve) => (start = resolve));
  await page.route(/\.(tsx?|m?js)(\?|$)|@id|@vite/, async (route) => {
    await started;
    await route.continue();
  });
  await page.goto("/", { waitUntil: "commit" });
  await search(page).fill("canon");
  start();
  await expect(page.locator("#pieces")).toContainText("1 piece");
  await expect(search(page)).toHaveValue("canon");
});

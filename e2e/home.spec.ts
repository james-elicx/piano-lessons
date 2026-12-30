import {
  addMusic,
  expect,
  listOf,
  melody,
  openHome,
  openStarter,
  perform,
  signIn,
  test,
} from "./piano";

const KEYS = [64, 64, 65, 67, 67, 65, 64, 62, 60, 60, 62, 64, 64, 62, 62];
const BEATS = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.5, 0.5, 2];

test("a practised piece is first among what to carry on with", async ({ page }) => {
  await openHome(page);
  const shelf = listOf(page);
  const inProgress = page.getByRole("region", { name: "In progress" });
  await expect(shelf.getByRole("button", { name: "Ode to Joy", exact: true })).toBeVisible();
  await expect(inProgress).toHaveCount(0);

  await openStarter(page, /ode to joy/i);
  await page.getByRole("button", { name: "Next step" }).click();
  await perform(page, melody(KEYS, BEATS, 140));
  await expect(page.getByRole("heading", { name: "Clean pass" })).toBeVisible();
  await page.getByRole("link", { name: "Your pieces" }).click();

  await expect(inProgress.getByRole("link", { name: "Ode to Joy" })).toBeVisible();
  // Where it always was too, with how far it is.
  await expect(shelf.getByRole("listitem").filter({ hasText: "Ode to Joy" })).toContainText("%");
  await expect(shelf.getByRole("listitem")).toHaveCount(8);
  const pictures = page.locator("section img");
  const blank = () =>
    pictures.evaluateAll(
      (all: HTMLImageElement[]) => all.filter((img) => !img.naturalWidth).length,
    );
  await expect.poll(blank).toBe(0);
  await page.screenshot({ path: "test-results/home-in-progress.png" });

  // It can be dropped right there, also by a guest, and the piece itself stays.
  await inProgress.getByRole("button", { name: "More actions for Ode to Joy" }).click();
  await page.getByRole("menuitem", { name: "Clear progress" }).click();
  await expect(inProgress).toHaveCount(0);
  const card = shelf.getByRole("listitem").filter({ hasText: "Ode to Joy" });
  await expect(card).toContainText("Built in");
  await expect(card).not.toContainText("%");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(card).toContainText("%");
  await inProgress.getByRole("link", { name: "Ode to Joy" }).click();
  await page.waitForURL(/\/practice\//);
});

test("imported music gets a cover of its own and fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await openHome(page);
  await page.waitForLoadState("networkidle");
  const notes = ["C", "D", "E", "F"].map(
    (step) =>
      `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>`,
  );
  const xml = `<?xml version="1.0"?><score-partwise version="4.0"><work><work-title>Four notes</work-title></work><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${notes.join("")}</measure></part></score-partwise>`;
  await addMusic(page, { name: "four.musicxml", mimeType: "text/xml", buffer: Buffer.from(xml) });
  await page.screenshot({ path: "test-results/add-music-phone.png" });
  await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
  const card = listOf(page).getByRole("listitem").filter({ hasText: "Four notes" });
  await expect(card.locator("img")).toBeVisible();
  const drawn = () => card.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth);
  await expect.poll(drawn).toBeGreaterThan(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  await card.getByRole("button", { name: "Four notes", exact: true }).click();
  await page.waitForURL(/\/practice\//);
  await page.getByRole("link", { name: "Your pieces" }).click();
  const started = page.getByRole("region", { name: "In progress" }).getByRole("listitem");
  await expect(started).toHaveCount(1);
  await page.screenshot({ path: "test-results/home-phone.png" });
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(wide).toBeLessThanOrEqual(0);
});

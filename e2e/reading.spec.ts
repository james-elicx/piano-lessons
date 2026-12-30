import type { Page } from "@playwright/test";
import { staffNote } from "../lib/reading/notes";
import type { Hand } from "../lib/score/types";
import { connectPiano, expect, openStarter, test } from "./piano";

const asked = (page: Page) => page.getByTestId("here").getAttribute("data-note");

async function keyOf(page: Page) {
  const [hand, name] = (await asked(page))!.split(":");
  return staffNote(hand as Hand, name).midi;
}

async function tap(page: Page, midi: number) {
  await page.evaluate((key) => {
    const { midiSend } = window as unknown as { midiSend: (data: number[]) => void };
    midiSend([0x90, key, 80]);
    midiSend([0x80, key, 0]);
  }, midi);
}

/** Plays every note of a round right. */
async function readRound(page: Page) {
  const next = page.getByRole("button", { name: "Next round" });
  const count = page.getByText(/^\d+ of \d+$/);
  await expect(count).toBeVisible();
  const [, total] = (await count.innerText()).split(" of ").map(Number);
  for (let i = 1; i <= total; i++) {
    await expect(count).toHaveText(`${i} of ${total}`);
    await tap(page, await keyOf(page));
  }
  await expect(next).toBeVisible();
}

test("notes are learned in a round, turn into a tune, and are remembered", async ({ page }) => {
  // A piece in progress, for the tune.
  await openStarter(page, /ode to joy/i);
  await page.goto("/");
  await page.getByRole("link", { name: "Find the note" }).click();
  await page.waitForURL(/\/read$/);
  await connectPiano(page);
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByText("New note. This is middle C")).toBeVisible();
  await readRound(page);
  // A note that happened to come up less often needs another round.
  await expect(page.getByText(/^[2-5] of 40 notes learned$/)).toBeVisible();

  await page.getByRole("button", { name: "Next round" }).click();
  await readRound(page);
  await expect(page.getByRole("heading", { name: /You just read Ode to Joy/ })).toBeVisible();

  await page.getByRole("link", { name: "Your pieces" }).click();
  await expect(page.getByText(/You can read [2-7] of 40 notes/)).toBeVisible();
});

test("a wrong key brings a hint, and a second one shows the key", async ({ page }) => {
  await page.goto("/read");
  await connectPiano(page);
  await page.getByRole("button", { name: "Start", exact: true }).click();
  // Past the new notes, to one that is up for the second time and is not middle C.
  const seen = new Set<string>();
  for (let i = 1; ; i++) {
    await expect(page.getByText(`${i} of 20`)).toBeVisible();
    const note = (await asked(page))!;
    if (seen.has(note) && note !== "right:C4") break;
    seen.add(note);
    await tap(page, await keyOf(page));
  }
  await tap(page, 61);
  await expect(
    page.getByText(/That was a black key\. \w+ steps? up from middle C\./),
  ).toBeVisible();
  await tap(page, 61);
  await expect(page.getByText(/That was a black key\. This is [D-G]/)).toBeVisible();
});

test("the keys are there when no hands are shown", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("GL_INVALID")) problems.push(message.text());
  });
  await page.goto("/read");
  await expect(page.locator("canvas").first()).toBeVisible();
  // Long enough for the 3D piano to load and draw.
  await page.waitForTimeout(4000);
  expect(problems).toEqual([]);
});

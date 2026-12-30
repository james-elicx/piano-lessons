// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import { ComputerKeyboard } from "@/lib/midi/computer-keyboard";

let keyboard: ComputerKeyboard;
let log: string[];

beforeEach(() => {
  document.body.innerHTML = "";
  keyboard = new ComputerKeyboard();
  log = [];
  keyboard.onNote(({ type, midi }) => log.push(`${type} ${midi}`));
  keyboard.attach();
});
afterEach(() => keyboard.detach());

const down = (code: string, init: KeyboardEventInit = {}, target: EventTarget = window) =>
  target.dispatchEvent(new KeyboardEvent("keydown", { code, bubbles: true, ...init }));
const up = (code: string, init: KeyboardEventInit = {}) =>
  window.dispatchEvent(new KeyboardEvent("keyup", { code, bubbles: true, ...init }));

test("the home row starts at middle C with black keys above it", () => {
  for (const code of ["KeyA", "KeyW", "KeyS", "KeyJ", "KeyK"]) down(code);
  expect(log).toEqual(["on 60", "on 61", "on 62", "on 71", "on 72"]);
});

test("a held key plays once and is released once", () => {
  down("KeyA");
  down("KeyA", { repeat: true });
  up("KeyA");
  up("KeyA");
  expect(log).toEqual(["on 60", "off 60"]);
});

test("a key held through an octave change releases the note it started", () => {
  down("KeyA");
  down("KeyX");
  up("KeyA");
  down("KeyA");
  expect(keyboard.octave).toBe(5);
  expect(log).toEqual(["on 60", "off 60", "on 72"]);
});

test("the octave stops at the ends of the piano", () => {
  for (let i = 0; i < 10; i++) down("KeyZ");
  down("KeyA");
  for (let i = 0; i < 10; i++) down("KeyX");
  down("KeyK");
  expect(log).toEqual(["on 24", "on 108"]);
});

test("shortcuts and practice keys are left alone", () => {
  down("KeyA", { metaKey: true });
  down("KeyS", { ctrlKey: true });
  for (const code of ["Space", "ArrowLeft", "KeyR", "KeyL", "Digit1"]) down(code);
  expect(log).toEqual([]);
});

test("typing in a text field is not playing, but a focused slider is no obstacle", () => {
  document.body.innerHTML = `<input id="text"><textarea></textarea><input id="speed" type="range">`;
  down("KeyA", {}, document.querySelector("#text")!);
  down("KeyA", {}, document.querySelector("textarea")!);
  expect(log).toEqual([]);
  down("KeyA", {}, document.querySelector("#speed")!);
  expect(log).toEqual(["on 60"]);
});

test("losing focus or detaching releases held keys", () => {
  down("KeyA");
  window.dispatchEvent(new Event("blur"));
  down("KeyS");
  keyboard.detach();
  down("KeyD");
  expect(log).toEqual(["on 60", "off 60", "on 62", "off 62"]);
});

test("Command releases held keys because their keyup never arrives", () => {
  down("KeyA");
  up("MetaLeft", { key: "Meta" });
  expect(log).toEqual(["on 60", "off 60"]);
});

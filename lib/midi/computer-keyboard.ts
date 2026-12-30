import type { NoteInput } from "./types";

/**
 * Laid out like a piano around the home row, by position, so it also works on AZERTY and QWERTZ.
 * It stops at K because L, R, Space, arrows and digits are practice shortcuts.
 */
const KEYS = [
  "KeyA",
  "KeyW",
  "KeyS",
  "KeyE",
  "KeyD",
  "KeyF",
  "KeyT",
  "KeyG",
  "KeyY",
  "KeyH",
  "KeyU",
  "KeyJ",
  "KeyK",
];
const VELOCITY = 0.7;
const LOWEST_OCTAVE = 1;
const HIGHEST_OCTAVE = 7;

/** Plays notes from the computer keyboard, for trying things out without a piano. */
export class ComputerKeyboard {
  /** Octave of the A key: 4 starts at middle C. Z and X move it. */
  octave = 4;
  private readonly held = new Map<string, number>();
  private readonly noteListeners = new Set<(note: NoteInput) => void>();
  private readonly octaveListeners = new Set<() => void>();
  private detachTarget: (() => void) | null = null;

  onNote = (listener: (note: NoteInput) => void) => {
    this.noteListeners.add(listener);
    return () => {
      this.noteListeners.delete(listener);
    };
  };

  /** Called when `octave` changes. */
  subscribe = (listener: () => void) => {
    this.octaveListeners.add(listener);
    return () => {
      this.octaveListeners.delete(listener);
    };
  };

  /** Starts listening. Returns `detach`. */
  attach(target: Window = window): () => void {
    this.detach();
    const { document } = target;
    const onHide = () => document.hidden && this.releaseAll();
    target.addEventListener("keydown", this.onKeyDown);
    target.addEventListener("keyup", this.onKeyUp);
    target.addEventListener("blur", this.releaseAll);
    document.addEventListener("visibilitychange", onHide);
    this.detachTarget = () => {
      target.removeEventListener("keydown", this.onKeyDown);
      target.removeEventListener("keyup", this.onKeyUp);
      target.removeEventListener("blur", this.releaseAll);
      document.removeEventListener("visibilitychange", onHide);
    };
    return this.detach;
  }

  detach = () => {
    this.detachTarget?.();
    this.detachTarget = null;
    this.releaseAll();
  };

  private readonly onKeyDown = (event: KeyboardEvent) => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.isComposing || isTyping(event.target)) return;
    if (event.code === "KeyZ" || event.code === "KeyX") {
      this.shiftOctave(event.code === "KeyZ" ? -1 : 1);
      return;
    }
    const step = KEYS.indexOf(event.code);
    if (step < 0 || this.held.has(event.code)) return;
    const midi = (this.octave + 1) * 12 + step;
    this.held.set(event.code, midi);
    this.emit("on", midi, event.timeStamp);
  };

  private readonly onKeyUp = (event: KeyboardEvent) => {
    // macOS sends no keyup for letters released while Command is down.
    if (event.key === "Meta") this.releaseAll();
    const midi = this.held.get(event.code);
    if (midi === undefined) return;
    this.held.delete(event.code);
    this.emit("off", midi, event.timeStamp);
  };

  private readonly releaseAll = () => {
    const notes = [...this.held.values()];
    this.held.clear();
    for (const midi of notes) this.emit("off", midi, performance.now());
  };

  private shiftOctave(by: number) {
    const octave = Math.min(HIGHEST_OCTAVE, Math.max(LOWEST_OCTAVE, this.octave + by));
    if (octave === this.octave) return;
    this.octave = octave;
    for (const listener of this.octaveListeners) listener();
  }

  private emit(type: NoteInput["type"], midi: number, timeStamp: number) {
    const time = timeStamp > 0 ? timeStamp : performance.now();
    const velocity = type === "on" ? VELOCITY : 0;
    for (const listener of this.noteListeners) {
      listener({ type, midi, velocity, time, source: "keyboard" });
    }
  }
}

const NOT_TEXT = new Set(["button", "checkbox", "radio", "range", "color", "file", "submit"]);

/** Letters mean text here. A focused slider or checkbox does not count. */
function isTyping(target: EventTarget | null) {
  if (!(target instanceof Element)) return false;
  if (target instanceof HTMLInputElement) return !NOT_TEXT.has(target.type);
  return Boolean(
    target.closest("textarea, select, [contenteditable]:not([contenteditable='false'])"),
  );
}

/**
 * The playhead moves 60 times a second, so it must never live in React state. The practice screen
 * owns one, moves it from a single requestAnimationFrame loop, and the sheet and the piano subscribe.
 */
export interface PlayheadReader {
  readonly beat: number;
  /** True while the beat advances by itself. False when paused or held at a gate. */
  readonly moving: boolean;
  readonly subscribe: (listener: () => void) => () => void;
}

export class Playhead implements PlayheadReader {
  beat = 0;
  moving = false;
  private readonly listeners = new Set<() => void>();

  set(beat: number, moving: boolean) {
    if (beat === this.beat && moving === this.moving) return;
    this.beat = beat;
    this.moving = moving;
    for (const listener of this.listeners) listener();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
}

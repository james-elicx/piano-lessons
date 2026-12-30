import type { MeasureRange, SheetController, SheetHit } from "./sheet-controller";

/** Further than this and a press is a drag. */
const DRAG_DISTANCE = 10;
/** Dragging this close to the top or bottom edge scrolls. */
const EDGE = 30;

interface Press {
  pointer: number;
  x: number;
  y: number;
  /** Where the pointer went down. */
  hit: SheetHit;
  /** What a drag selects from: the pressed bar, or the far end of the range for a handle. */
  anchor: SheetHit;
  dragging: boolean;
}

/** Click to seek, drag across bars to select them, drag a handle to move one end. */
export class SheetPointer {
  private press: Press | null = null;
  private lastTapped: SheetHit | null = null;
  private last = { x: 0, y: 0 };
  private autoScroll = 0;
  private readonly listening = new AbortController();

  constructor(
    private readonly surface: HTMLElement,
    private readonly sheet: SheetController,
  ) {
    const options = { signal: this.listening.signal };
    surface.addEventListener("pointerdown", this.down, options);
    surface.addEventListener("pointermove", this.move, options);
    surface.addEventListener("pointerup", this.up, options);
    surface.addEventListener("pointercancel", this.cancel, options);
    surface.addEventListener("pointerleave", () => this.sheet.setHover(null), options);
    window.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Escape" && this.press) this.cancel();
      },
      options,
    );
  }

  destroy() {
    this.listening.abort();
    cancelAnimationFrame(this.autoScroll);
  }

  private readonly down = (event: PointerEvent) => {
    if (event.button !== 0 || this.press) return;
    const hit = this.sheet.hitTest(event.clientX, event.clientY);
    if (!hit) return;
    const edge = (event.target as HTMLElement).dataset?.edge as "start" | "end" | undefined;
    const opposite = edge && this.sheet.rangeEnd(edge === "start" ? "end" : "start");
    this.press = {
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      hit,
      anchor: opposite ?? hit,
      // A handle lies over the first and last notes, so a press on it may still be a plain click.
      dragging: false,
    };
    this.last = { x: event.clientX, y: event.clientY };
    if (opposite) this.surface.setPointerCapture(event.pointerId);
  };

  private readonly move = (event: PointerEvent) => {
    const { press } = this;
    if (!press) {
      if (event.pointerType !== "touch")
        this.sheet.setHover(this.sheet.hitTest(event.clientX, event.clientY));
      return;
    }
    if (event.pointerId !== press.pointer) return;
    this.last = { x: event.clientX, y: event.clientY };
    if (!press.dragging) {
      const distance = Math.hypot(event.clientX - press.x, event.clientY - press.y);
      if (distance < DRAG_DISTANCE || !this.sheet.canSelect) return;
      press.dragging = true;
      this.surface.setPointerCapture(event.pointerId);
      this.sheet.setHover(null);
    }
    this.select();
    this.scrollAtEdges();
  };

  private readonly up = (event: PointerEvent) => {
    const { press } = this;
    if (!press || event.pointerId !== press.pointer) return;
    this.stop();
    if (press.dragging) {
      this.sheet.commitRange();
      return;
    }
    const anchor = this.lastTapped ?? this.sheet.rangeEnd("start");
    if (event.shiftKey && anchor && this.sheet.canSelect) {
      this.sheet.previewRange(this.sheet.rangeBetween(anchor, press.hit));
      this.sheet.commitRange();
      return;
    }
    this.lastTapped = press.hit;
    this.sheet.seekTo(press.hit);
  };

  private readonly cancel = () => {
    if (this.press?.dragging) this.sheet.previewRange(null);
    this.stop();
  };

  private stop() {
    this.press = null;
    cancelAnimationFrame(this.autoScroll);
    this.autoScroll = 0;
  }

  private select() {
    const to = this.sheet.hitTest(this.last.x, this.last.y);
    const range: MeasureRange | null = to && this.sheet.rangeBetween(this.press!.anchor, to);
    if (range) this.sheet.previewRange(range);
  }

  private scrollAtEdges() {
    if (this.autoScroll) return;
    const box = this.surface.getBoundingClientRect();
    const step = () => {
      const above = this.last.y < box.top + EDGE;
      const below = this.last.y > box.bottom - EDGE;
      if (!this.press || (!above && !below)) {
        this.autoScroll = 0;
        return;
      }
      this.sheet.scrollBy(above ? -5 : 5);
      this.select();
      this.autoScroll = requestAnimationFrame(step);
    };
    this.autoScroll = requestAnimationFrame(step);
  }
}

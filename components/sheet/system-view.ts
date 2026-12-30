import type { Hand } from "@/lib/score/types";
import type { EngravedSystem, Head } from "./engraving";

export type NoteMark = "good" | "early" | "late" | "missed" | "wrong-near";
export type HeatLevel = 0 | 1 | 2 | 3;

const SVG = "http://www.w3.org/2000/svg";
const HEAT_OPACITY = [0, 0.07, 0.14, 0.24];
const NOTE_MARKS = ["good", "early", "late", "missed"] as const;

function shape(parent: SVGElement, name: string, attributes: Record<string, string | number>) {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  parent.appendChild(element);
  return element;
}
const layer = (parent: Element) => {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("width", "100%");
  svg.setAttribute("height", "100%");
  svg.setAttribute("aria-hidden", "true");
  parent.appendChild(svg);
  return svg;
};
const group = (parent: SVGElement) => shape(parent, "g", {}) as SVGGElement;

/** One engraved system in the page, with everything drawn under and over the print. */
export class SystemView {
  readonly element = document.createElement("div");
  private readonly notes = new Map<string, SVGGElement>();
  private readonly marks = new Map<string, Element>();
  private readonly heatLayer: SVGGElement;
  private readonly hoverLayer: SVGGElement;
  private readonly gateLayer: SVGGElement;
  private readonly dimLayer: SVGGElement;
  private readonly markLayer: SVGGElement;
  private readonly engraving = document.createElement("div");
  private readonly handles: HTMLElement[] = [];

  constructor(
    readonly system: EngravedSystem,
    private readonly space: number,
    private readonly handOf: ReadonlyMap<string, Hand>,
  ) {
    const { element } = this;
    element.className = "sheet-system";
    element.style.width = `${system.width}px`;
    element.style.height = `${system.height}px`;
    const backdrop = document.createElement("div");
    backdrop.className = "sheet-backdrop";
    element.appendChild(backdrop);
    const under = layer(element);
    this.heatLayer = group(under);
    this.hoverLayer = group(under);
    this.gateLayer = group(under);
    this.engraving.className = "sheet-engraving";
    this.engraving.innerHTML = system.svg;
    element.appendChild(this.engraving);
    const over = layer(element);
    this.dimLayer = group(over);
    this.markLayer = group(over);

    for (const note of this.engraving.querySelectorAll<SVGGElement>("g.note")) {
      this.notes.set(note.id, note);
      if (system.heads[note.id]?.solid) note.classList.add("is-solid");
      const hand = handOf.get(note.id);
      if (hand) note.classList.add(`is-${hand}`);
    }
  }

  /** The cursor sits under the print, so it never hides a notehead. */
  holdCursor(cursor: HTMLElement) {
    if (cursor.parentElement !== this.element) this.element.insertBefore(cursor, this.engraving);
  }

  /** Prints everything the given hand plays lighter: notes, rests, slurs, fingers, ledger lines. */
  fade(other: Hand | null, handOfStaff: ReadonlyMap<string, Hand>) {
    for (const faded of this.engraving.querySelectorAll(".is-other"))
      faded.classList.remove("is-other");
    if (!other) return;
    const staffIsOther = (element: Element) =>
      handOfStaff.get(element.closest("g.staff")?.getAttribute("data-n") ?? "") === other;
    const allOther = (element: Element) => {
      const notes = element.matches("g.note") ? [element] : [...element.querySelectorAll("g.note")];
      return notes.length
        ? notes.every(
            (note) => (this.handOf.get(note.id) ?? (staffIsOther(note) && other)) === other,
          )
        : staffIsOther(element);
    };
    for (const part of this.engraving.querySelectorAll("g.layer")) {
      if (allOther(part)) part.classList.add("is-other");
      else
        for (const inner of part.querySelectorAll("g.beam, g.chord, g.note"))
          if (allOther(inner)) inner.classList.add("is-other");
    }
    for (const lines of this.engraving.querySelectorAll("g.ledgerLines"))
      if (staffIsOther(lines)) lines.classList.add("is-other");
    for (const mark of this.engraving.querySelectorAll("[data-startid]")) {
      const start = this.engraving.querySelector(
        `[id="${CSS.escape(mark.getAttribute("data-startid")!.replace(/^#/, ""))}"]`,
      );
      if (start && allOther(start)) mark.classList.add("is-other");
    }
  }

  /**
   * Prints a name inside each notehead. It goes into the note itself, so it takes on the colour of
   * whatever happens to the note: its hand, a mistake, or the hand that is not practised.
   */
  setNames(names: ReadonlyMap<string, string> | null) {
    for (const name of this.engraving.querySelectorAll(".sheet-name")) name.remove();
    if (!names) return;
    const print = this.engraving.querySelector("svg")!;
    const [, from, width] = print.getAttribute("viewBox")!.split(" ").map(Number);
    const s = this.space;
    for (const [id, note] of this.notes) {
      const head = this.system.heads[id];
      const name = names.get(id);
      if (!head || !name) continue;
      const place = shape(note, "g", {
        class: "sheet-name",
        // The print has units of its own. In here they are pixels again.
        transform: `translate(0 ${from}) scale(${width / this.system.width}) translate(${head.x} ${head.y})`,
      });
      shape(place, "ellipse", {
        rx: Math.max(head.halfWidth, s * (name.length > 1 ? 0.95 : 0.74)),
        ry: s * 0.58,
        "stroke-width": s * 0.13,
      });
      const text = shape(place, "text", { y: s * 0.33, "font-size": s * 0.94 });
      text.textContent = name[0];
      if (name.length > 1) {
        const sign = shape(text, "tspan", { "font-size": s * 0.8 });
        sign.textContent = name.slice(1);
      }
    }
  }

  setActive(id: string, active: boolean) {
    this.notes.get(id)?.classList.toggle("is-active", active);
  }

  setGate(ids: string[]) {
    this.gateLayer.replaceChildren();
    for (const id of ids) {
      const head = this.system.heads[id];
      const hand = this.handOf.get(id);
      if (!head || !hand) continue;
      const pad = this.space * 0.62;
      const [width, height] = [head.halfWidth * 2 + pad * 2, this.space + pad * 2];
      shape(this.gateLayer, "rect", {
        class: `sheet-gate-${hand}`,
        x: head.x - width / 2,
        y: head.y - height / 2,
        width,
        height,
        rx: height / 2,
      });
    }
  }

  setMark(id: string, mark: NoteMark | null) {
    const note = this.notes.get(id);
    const head = this.system.heads[id];
    if (!note || !head) return;
    this.marks.get(id)?.remove();
    this.marks.delete(id);
    for (const name of NOTE_MARKS) note.classList.toggle(`is-${name}`, name === mark);
    if (mark === "early" || mark === "late") this.marks.set(id, this.drawTiming(head, mark));
    if (mark === "missed") {
      const ring = { class: "sheet-missed-ring", cx: head.x, cy: head.y, r: this.space * 1.15 };
      this.marks.set(
        id,
        shape(this.markLayer, "circle", { ...ring, "stroke-width": this.space * 0.18 }),
      );
    }
    if (mark === "wrong-near") this.marks.set(id, this.drawWrong(head));
  }

  /** An arrow on the side the note was played: left of the note is before it. */
  private drawTiming(head: Head, mark: "early" | "late") {
    const s = this.space;
    const [side, direction] = mark === "early" ? [head.left - s, -1] : [head.right + s, 1];
    const chip = group(this.markLayer);
    chip.setAttribute("transform", `translate(${side} ${head.y})`);
    shape(chip, "circle", { class: "sheet-timing-chip", r: s * 0.78, "stroke-width": s * 0.16 });
    shape(chip, "path", {
      class: "sheet-timing-arrow",
      "stroke-width": s * 0.2,
      d: `M${-0.4 * s * direction} 0H${0.4 * s * direction}M${0.08 * s * direction} ${-0.34 * s}L${0.42 * s * direction} 0L${0.08 * s * direction} ${0.34 * s}`,
    });
    return chip;
  }

  private drawWrong(head: Head) {
    const s = this.space;
    const cross = group(this.markLayer);
    cross.setAttribute("transform", `translate(${head.right + s * 0.75} ${head.y - s * 0.75})`);
    const d = `M${-0.4 * s} ${-0.4 * s}L${0.4 * s} ${0.4 * s}M${0.4 * s} ${-0.4 * s}L${-0.4 * s} ${0.4 * s}`;
    shape(cross, "path", { class: "sheet-wrong-halo", d, "stroke-width": s * 0.6 });
    shape(cross, "path", { class: "sheet-wrong", d, "stroke-width": s * 0.26 });
    return cross;
  }

  setHover(slot: number | null, label = "") {
    this.hoverLayer.replaceChildren();
    if (slot === null) return;
    const { left, right } = this.system.measures[slot];
    const top = this.system.staffTop - this.space * 1.4;
    shape(this.hoverLayer, "rect", {
      class: "sheet-hover",
      x: left,
      y: top,
      width: right - left,
      height: this.system.staffBottom + this.space * 1.4 - top,
      rx: 6,
    });
    const text = shape(this.hoverLayer, "text", {
      class: "sheet-hover-label",
      x: right - 7,
      y: (this.system.staffTop + this.system.staffBottom) / 2 + 5,
      "text-anchor": "end",
    });
    text.textContent = label;
  }

  /** `inRange` per bar, or null when everything is practised. */
  setRange(inRange: boolean[] | null) {
    this.dimLayer.replaceChildren();
    if (!inRange) return;
    const { measures, height } = this.system;
    let from: number | null = null;
    for (let i = 0; i <= measures.length; i++) {
      const dimmed = i < measures.length && !inRange[i];
      if (dimmed) from ??= i ? measures[i].left : 0;
      else if (from !== null) {
        const to = i < measures.length ? measures[i].left - 1 : this.system.width + this.space;
        shape(this.dimLayer, "rect", {
          class: "sheet-dim",
          x: from - (from ? 0 : this.space * 2),
          y: -this.space,
          width: to - from + (from ? 0 : this.space * 2),
          height: height + this.space * 2,
        });
        from = null;
      }
    }
  }

  setHandles(places: { slot: number; edge: "start" | "end" }[]) {
    for (const handle of this.handles.splice(0)) handle.remove();
    for (const { slot, edge } of places) {
      const measure = this.system.measures[slot];
      const x = edge === "end" ? measure.right : slot ? measure.left : measure.start - this.space;
      const handle = document.createElement("div");
      handle.className = "sheet-handle";
      handle.dataset.edge = edge;
      handle.style.left = `${x}px`;
      handle.style.top = `${this.system.staffTop - this.space}px`;
      handle.style.height = `${this.system.staffBottom - this.system.staffTop + this.space * 2}px`;
      this.element.appendChild(handle);
      this.handles.push(handle);
    }
  }

  setHeat(levels: HeatLevel[]) {
    this.heatLayer.replaceChildren();
    const s = this.space;
    levels.forEach((level, slot) => {
      if (!level) return;
      const { left, right } = this.system.measures[slot];
      const top = this.system.staffTop - s;
      shape(this.heatLayer, "rect", {
        class: "sheet-heat",
        "fill-opacity": HEAT_OPACITY[level],
        x: left + 1,
        y: top,
        width: right - left - 2,
        height: this.system.staffBottom + s - top,
        rx: 6,
      });
      // The count says the same as the tint, for eyes that cannot compare tints.
      for (let i = 0; i < level; i++)
        shape(this.heatLayer, "rect", {
          class: "sheet-heat-tick",
          x: (left + right) / 2 + (i - level / 2) * s * 1.7 + s * 0.15,
          y: this.system.height + s * 0.35,
          width: s * 1.4,
          height: s * 0.45,
          rx: s * 0.22,
        });
    });
  }
}

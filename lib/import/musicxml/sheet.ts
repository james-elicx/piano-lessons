import { ImportError, type ImportWarning } from "@/lib/score/types";
import { allOf, append, childrenOf, find, insert, make, numberOf, textOf } from "./dom";
import { type PlayedPart, selectParts } from "./parts";
import { jumpFromWords, tempoFromWords } from "./words";

/**
 * Turns the document into the sheet that is practised: only the piano, with a unique id on every
 * note and measure. Everything the reader needs is in the kept parts afterwards.
 */
export function prepareSheet(input: Element): {
  root: Element;
  parts: PlayedPart[];
  warnings: ImportWarning[];
} {
  const root = input.localName === "score-timewise" ? toPartwise(input) : input;
  if (root.localName !== "score-partwise")
    throw new ImportError(
      "This is an XML file, but it is not sheet music.",
      "Import a MusicXML file, which ends in .musicxml or .mxl.",
    );

  const { parts, removed, warnings } = selectParts(root);
  for (const el of removed) keepSystemMarks(el, parts[0].el);
  removeParts(root, parts, removed);
  keepJumpsInTheirBar(parts[0].el);
  // Condensed rests and repeat signs hide bars that the learner still has to count through.
  for (const part of parts) for (const el of allOf(part.el, "measure-style")) el.remove();
  assignIds(parts);
  return { root, parts, warnings };
}

function toPartwise(timewise: Element): Element {
  const root = make(timewise, "score-partwise");
  for (const { name, value } of Array.from(timewise.attributes))
    if (!name.startsWith("xmlns")) root.setAttribute(name, value);
  const parts = new Map<string, Element>();
  for (const el of childrenOf(timewise)) {
    if (el.localName !== "measure") {
      append(root, el);
      continue;
    }
    for (const source of childrenOf(el, "part")) {
      const id = source.getAttribute("id") ?? "P1";
      let part = parts.get(id);
      if (!part) {
        part = make(timewise, "part");
        part.setAttribute("id", id);
        parts.set(id, part);
      }
      const measure = make(timewise, "measure");
      for (const { name, value } of Array.from(el.attributes)) measure.setAttribute(name, value);
      append(measure, ...childrenOf(source));
      append(part, measure);
    }
  }
  append(root, ...parts.values());
  timewise.replaceWith(root);
  return root;
}

/** What a direction means for the whole score, not just for the part it is printed above. */
function systemKinds(direction: Element): string[] {
  const kinds: string[] = [];
  const sounds = direction.localName === "sound" ? [direction] : childrenOf(direction, "sound");
  const has = (name: string) => sounds.some((sound) => sound.hasAttribute(name));
  const types = childrenOf(direction, "direction-type");
  const prints = (name: string) => types.some((type) => find(type, name));
  const words = types.flatMap((type) =>
    childrenOf(type, "words").map((el) => el.textContent ?? ""),
  );
  const jump = jumpFromWords(words.join(" "));
  if (has("tempo") || prints("metronome") || tempoFromWords(words.join(" "))) kinds.push("tempo");
  if (prints("rehearsal")) kinds.push("rehearsal");
  if (has("segno") || prints("segno")) kinds.push("segno");
  if (has("coda") || prints("coda") || has("tocoda") || jump.toCoda) kinds.push("coda");
  if (has("dacapo") || has("dalsegno") || jump.daCapo || jump.dalSegno) kinds.push("jump");
  if (has("fine") || jump.fine) kinds.push("fine");
  return kinds;
}

/**
 * Tempo, rehearsal marks, jumps and endings are often written only in the top part. Copies the ones
 * the piano part does not have before that part is removed.
 */
function keepSystemMarks(from: Element, to: Element): void {
  const source = walkPart(from);
  walkPart(to).forEach((target, index) => {
    if (!source[index]) return;
    const present = new Set(childrenOf(target.el).flatMap(systemKinds));
    const copies: Element[] = [];
    for (const { el, at } of source[index].marks) {
      if (el.localName === "barline") {
        copyBarline(el, target.el);
        continue;
      }
      const kinds = systemKinds(el);
      if (!kinds.length || kinds.every((kind) => present.has(kind))) continue;
      const copy = el.cloneNode(true) as Element;
      for (const name of ["voice", "staff"]) find(copy, name)?.remove();
      setOffset(copy, at * target.divisions);
      copies.push(copy);
    }
    const first = childrenOf(target.el).find(
      (el) => el.localName !== "print" && el.localName !== "attributes" && !isLeftBarline(el),
    );
    insert(target.el, first ?? null, ...copies);
  });
}

interface WalkedMeasure {
  el: Element;
  /** Divisions per quarter at the start of the bar. */
  divisions: number;
  /** Length in quarters. */
  end: number;
  /** Directions, sounds and barlines, with their position in quarters. */
  marks: { el: Element; at: number; divisions: number }[];
}

function walkPart(part: Element): WalkedMeasure[] {
  let divisions = 1;
  return childrenOf(part, "measure").map((measure) => {
    let at = 0;
    let end = 0;
    let first: number | null = null;
    const marks: WalkedMeasure["marks"] = [];
    for (const el of childrenOf(measure)) {
      const quarters = (name: string) => (numberOf(el, name) ?? 0) / divisions;
      switch (el.localName) {
        case "attributes":
          divisions = numberOf(el, "divisions") ?? divisions;
          break;
        case "backup":
          at = Math.max(0, at - quarters("duration"));
          break;
        case "forward":
          at += quarters("duration");
          break;
        case "note":
          if (!find(el, "chord") && !find(el, "grace")) at += quarters("duration");
          break;
        case "direction":
          marks.push({ el, at: Math.max(0, at + quarters("offset")), divisions });
          break;
        case "sound":
        case "barline":
          marks.push({ el, at, divisions });
      }
      if (el.localName !== "attributes") first ??= divisions;
      end = Math.max(end, at);
    }
    return { el: measure, divisions: first ?? divisions, end, marks };
  });
}

function setOffset(direction: Element, offset: number): void {
  find(direction, "offset")?.remove();
  if (!offset) return;
  const next = childrenOf(direction).find((el) => /^(?:voice|staff|sound)$/.test(el.localName));
  insert(direction, next ?? null, make(direction, "offset", String(Number(offset.toFixed(4)))));
}

/**
 * "D.C. al Fine" is written after the last note of its bar. Verovio prints it over the next bar,
 * where it would mean something else, so it moves back to the middle of its own bar.
 */
function keepJumpsInTheirBar(part: Element): void {
  for (const { end, marks } of walkPart(part))
    for (const { el, at, divisions } of marks) {
      if (el.localName !== "direction" || at < end || end === 0) continue;
      const leaves = systemKinds(el).some((kind) => kind === "jump" || kind === "fine");
      if (!leaves && !leadsToCoda(el)) continue;
      const own = numberOf(el, "offset") ?? 0;
      setOffset(el, own - (at - end / 2) * divisions);
    }
}

function leadsToCoda(direction: Element): boolean {
  const text = childrenOf(direction, "direction-type").map((type) => textOf(type, "words"));
  return find(direction, "sound")?.hasAttribute("tocoda") || jumpFromWords(text.join(" ")).toCoda;
}

const isLeftBarline = (el: Element) =>
  el.localName === "barline" && el.getAttribute("location") === "left";

function copyBarline(barline: Element, target: Element): void {
  if (!find(barline, "repeat") && !find(barline, "ending")) return;
  const location = barline.getAttribute("location") ?? "right";
  const own = childrenOf(target, "barline").find(
    (el) => (el.getAttribute("location") ?? "right") === location,
  );
  if (own && ["repeat", "ending"].every((name) => find(own, name) || !find(barline, name))) return;
  own?.remove();
  const copy = barline.cloneNode(true) as Element;
  if (location === "left") {
    const print = childrenOf(target, "print").at(-1);
    insert(target, print ? print.nextSibling : target.firstChild, copy);
  } else append(target, copy);
}

function removeParts(root: Element, parts: PlayedPart[], removed: Element[]): void {
  const list = find(root, "part-list");
  const gone = new Set(removed.map((el) => el.getAttribute("id")));
  for (const el of removed) el.remove();
  if (!list) return;
  for (const el of childrenOf(list))
    if (el.localName === "part-group" || gone.has(el.getAttribute("id"))) el.remove();
  if (parts.length < 2) return;

  // Two hands exported as two parts: put the right hand on top and join them like a piano.
  const [top, bottom] = parts.map((part) => part.el);
  insert(root, top.nextSibling, bottom);
  const scoreParts = [top, bottom].map((part) =>
    childrenOf(list, "score-part").find((el) => el.getAttribute("id") === part.getAttribute("id")),
  );
  const group = (type: string) => {
    const el = make(list, "part-group");
    el.setAttribute("number", "1");
    el.setAttribute("type", type);
    return el;
  };
  const start = group("start");
  append(start, make(list, "group-symbol", "brace"), make(list, "group-barline", "yes"));
  list.replaceChildren(start, ...scoreParts.filter((el) => el !== undefined), group("stop"));
}

function assignIds(parts: PlayedPart[]): void {
  let notes = 0;
  let measures = 0;
  for (const part of parts)
    for (const measure of childrenOf(part.el, "measure")) {
      measure.setAttribute("id", `bar-${++measures}`);
      for (const note of childrenOf(measure, "note")) note.setAttribute("id", `note-${++notes}`);
    }
}

const PLACEHOLDER =
  /^(?:untitled(?: score)?|title|score|composer(?: \/ arranger)?|subtitle|new score|unbenannt|sans titre)$/i;

const tidy = (text: string) => {
  const clean = text.replace(/\s+/g, " ").trim();
  return PLACEHOLDER.test(clean) ? "" : clean;
};

export function readTitles(root: Element, fileName: string): { title: string; composer: string } {
  const credits = childrenOf(root, "credit").filter(
    (el) => (el.getAttribute("page") ?? "1") === "1",
  );
  const credit = (type: string) => {
    const el = credits.find((entry) =>
      childrenOf(entry, "credit-type").some((kind) => kind.textContent?.trim() === type),
    );
    return el ? tidy(textOf(el, "credit-words")) : "";
  };
  const creators = find(root, "identification");
  const composer = creators
    ? childrenOf(creators, "creator").find((el) => el.getAttribute("type") === "composer")
    : undefined;

  return {
    title:
      tidy(textOf(root, "work", "work-title")) ||
      tidy(textOf(root, "movement-title")) ||
      credit("title") ||
      largestCredit(credits) ||
      titleFromFileName(fileName),
    composer: tidy(composer?.textContent ?? "") || credit("composer"),
  };
}

/** Untyped credits: a title is centred, near the top and clearly bigger than everything else. */
function largestCredit(credits: Element[]): string {
  const sized = credits
    .filter((el) => !find(el, "credit-type"))
    .flatMap((el) => childrenOf(el, "credit-words").slice(0, 1))
    .map((el) => ({
      text: tidy(el.textContent ?? ""),
      size: Number.parseFloat(el.getAttribute("font-size") ?? "0") || 0,
      centred: (el.getAttribute("justify") ?? el.getAttribute("halign")) === "center",
    }))
    .filter(({ text }) => text)
    .sort((a, b) => b.size - a.size);
  const [first, second] = sized;
  if (!first?.centred || first.size < 14) return "";
  return !second || first.size > second.size ? first.text : "";
}

function titleFromFileName(fileName: string): string {
  const base = fileName.split(/[\\/]/).at(-1) ?? "";
  return (
    base
      .replace(/\.(?:musicxml|mxl|xml|midi?|MID)$/i, "")
      .replace(/[_\s]+/g, " ")
      .trim() || "Untitled piece"
  );
}

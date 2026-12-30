import { ImportError } from "@/lib/score/types";

/** Everything here matches on `localName`, so files with a default namespace work unchanged. */

export function childrenOf(parent: Element, name?: string): Element[] {
  const found: Element[] = [];
  for (let el = parent.firstElementChild; el; el = el.nextElementSibling)
    if (!name || el.localName === name) found.push(el);
  return found;
}

/** First descendant along a path of child names, for example `find(note, "pitch", "step")`. */
export function find(parent: Element, ...path: string[]): Element | null {
  let at: Element | null = parent;
  for (const name of path) {
    let el: Element | null = at.firstElementChild;
    while (el && el.localName !== name) el = el.nextElementSibling;
    if (!el) return null;
    at = el;
  }
  return at;
}

export function textOf(parent: Element, ...path: string[]): string {
  return find(parent, ...path)?.textContent?.trim() ?? "";
}

/** A finite number, or null when the element is missing or not numeric. */
export function numberOf(parent: Element, ...path: string[]): number | null {
  return toNumber(textOf(parent, ...path));
}

export function toNumber(text: string | null): number | null {
  if (!text?.trim()) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

export function allOf(parent: Element | Document, name: string): Element[] {
  return Array.from(parent.getElementsByTagNameNS("*", name));
}

export function make(like: Element, name: string, text?: string): Element {
  const el = like.ownerDocument.createElementNS(like.namespaceURI, name);
  if (text !== undefined) el.textContent = text;
  return el;
}

// The Cloudflare types in this project redefine Element.append, after and before for text only, so
// these go through the plain Node methods.
export function append(parent: Element, ...children: Element[]): void {
  for (const child of children) parent.appendChild(child);
}

/** Inserts before `mark`, or at the end of the parent when `mark` is null. */
export function insert(parent: Element, mark: Node | null, ...children: Element[]): void {
  for (const child of children) parent.insertBefore(child, mark);
}

const BROKEN = "This MusicXML file is damaged and cannot be read.";
const BROKEN_HINT = "Export or download it again, then import the new copy.";

/** Parses MusicXML text and returns its root element. */
export function parseXml(text: string): Element {
  const clean = text
    // Control characters are illegal in XML, but some exporters let them through in lyrics.
    // oxlint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufeff]/g, "")
    .trimStart()
    // The text is already decoded, and nothing in the DTD is needed.
    .replace(/^<\?xml[^>]*\?>/, "")
    .replace(/<!DOCTYPE[^[>]*(\[[\s\S]*?\]\s*)?>/i, "");
  // Verovio does not understand prefixed element names such as <mx:note>.
  const prefix = clean.match(/<([\w-]+):score-(?:partwise|timewise)[\s>]/)?.[1];
  const source = prefix ? clean.replaceAll(new RegExp(`(</?)${prefix}:`, "g"), "$1") : clean;

  let root: Element | null = null;
  try {
    root = new DOMParser().parseFromString(source, "application/xml").documentElement;
  } catch {
    // Reported below, the same way as a <parsererror> document.
  }
  if (!root || root.localName === "parsererror" || allOf(root, "parsererror").length)
    throw new ImportError(BROKEN, BROKEN_HINT);
  return root;
}

export function serializeXml(root: Element): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(root)}`;
}

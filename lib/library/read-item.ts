import type { ImportedPiece } from "@/lib/score/types";
import type { BrowseItem } from "./browse";
import { scoreFile } from "./catalogue";
import { getPiece } from "./store";

export type Playable = Pick<ImportedPiece, "score" | "musicxml">;

/** Where a piece that comes with the app is, if it is one. */
export const publicFileOf = ({ starter, catalogue }: BrowseItem): string | undefined =>
  starter?.file ?? (catalogue && scoreFile(catalogue.id));

export async function fetchFile(url: string): Promise<ArrayBuffer> {
  // The same address can have a newer version now, whatever the browser was told before.
  const response = await fetch(url, { cache: "no-cache" });
  if (!response.ok) throw new Error(`${response.status} for ${url}`);
  return response.arrayBuffer();
}

/** The music of any piece on the shelf, without putting it in the library. */
export async function readItem(item: BrowseItem): Promise<Playable> {
  if (item.entry) {
    const piece = await getPiece(item.entry.id);
    if (!piece) throw new Error("The piece is not in the library any more");
    return piece;
  }
  const url = publicFileOf(item);
  if (!url) throw new Error("This piece has no file");
  const [bytes, { importFile }] = await Promise.all([fetchFile(url), import("@/lib/import")]);
  return importFile(url.replace(/^.*\//, ""), bytes);
}

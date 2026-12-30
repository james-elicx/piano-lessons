import { musicXmlIn } from "@/lib/import/content";
import { type Opening, openingOf } from "./opening";

/** The first notes in the file of a score. Null for a file that cannot be read: it still has a cover. */
export async function openingIn(bytes: Uint8Array): Promise<Opening | null> {
  try {
    const musicxml = await musicXmlIn(bytes);
    return musicxml ? openingOf(musicxml) : null;
  } catch (error) {
    console.warn("No notes for this cover", error);
    return null;
  }
}

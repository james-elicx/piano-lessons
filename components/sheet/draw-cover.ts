import { coverRequest, coverSvg } from "./cover";

/** A picture of the first line, as SVG text. */
export async function drawCover(musicxml: string): Promise<string> {
  const { engrave } = await import("./engraver-client");
  return coverSvg(await engrave(coverRequest(musicxml), new AbortController().signal));
}

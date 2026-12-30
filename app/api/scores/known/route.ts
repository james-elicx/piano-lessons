import { jsonOf, Refusal, signedIn } from "@/lib/server/api";
import { knownScores } from "@/lib/server/scores";

/** Asked before a large upload, so files that are here already are not sent again. */
export const POST = signedIn(async ({ request, account }) => {
  const { hashes } = await jsonOf(request);
  if (!Array.isArray(hashes) || hashes.length > 1000 || !hashes.every((h) => typeof h === "string"))
    throw new Refusal(400, "This request could not be read.");
  return Response.json(await knownScores(hashes, account));
});

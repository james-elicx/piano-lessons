import { readDetails } from "@/lib/library/score-info";
import { Refusal, signedIn } from "@/lib/server/api";
import { addScore, MOST_BYTES, ownList } from "@/lib/server/scores";

/** The uploads only this user can see. */
export const GET = signedIn(({ request, account }) => ownList(request, account));

/** A form with the `file`, its `cover`, `details` as JSON and `public`. */
export const POST = signedIn(async ({ request, account }) => {
  // Before it is all read into memory. The rest of the form is small.
  if (Number(request.headers.get("content-length")) > MOST_BYTES + 1_000_000)
    throw new Refusal(413, "This file is too large.");
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const cover = form?.get("cover");
  const details = readDetails(parsed(form?.get("details")));
  if (!(file instanceof File) || !details) throw new Refusal(400, "This upload could not be read.");
  const added = await addScore(
    {
      ...details,
      file: await file.arrayBuffer(),
      cover: typeof cover === "string" ? cover : null,
      public: form?.get("public") === "true",
    },
    account,
  );
  return Response.json(added, { status: added.existing ? 200 : 201 });
});

function parsed(json: unknown): unknown {
  try {
    return JSON.parse(String(json));
  } catch {
    return null;
  }
}

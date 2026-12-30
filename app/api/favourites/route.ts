import { done, jsonOf, signedIn } from "@/lib/server/api";
import { favouritesOf, saveFavourite } from "@/lib/server/library";

export const GET = signedIn(async ({ account }) => Response.json(await favouritesOf(account)));

export const PUT = signedIn(async ({ request, account }) => {
  const { key, on } = await jsonOf(request);
  await saveFavourite(key, on, account);
  return done();
});

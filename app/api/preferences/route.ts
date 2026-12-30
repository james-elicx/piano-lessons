import { done, jsonOf, signedIn } from "@/lib/server/api";
import { preferencesOf, savePreferences } from "@/lib/server/library";

export const GET = signedIn(async ({ account }) => Response.json(await preferencesOf(account)));

export const PUT = signedIn(async ({ request, account }) => {
  await savePreferences(await jsonOf(request), account);
  return done();
});

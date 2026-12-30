import { signedIn } from "@/lib/server/api";
import { piecesOf } from "@/lib/server/library";

/** The pieces this user has opened. */
export const GET = signedIn(async ({ account }) => Response.json(await piecesOf(account)));

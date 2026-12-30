import { getSessionCookie } from "better-auth/cookies";
import { env } from "cloudflare:workers";
import { headers } from "next/headers";
import { cache } from "react";
import type { Account } from "@/lib/account/types";
import { auth } from "./auth";

export interface Visitor {
  /** Null for a guest. */
  account: Account | null;
  /** Keep the session going. An answer that is for this visitor alone has to pass them on. */
  cookies: string[];
}

export async function visitorOf(from: Headers): Promise<Visitor> {
  // A guest is known without asking the database.
  if (!getSessionCookie(from)) return { account: null, cookies: [] };
  const { headers, response } = await auth.api.getSession({ headers: from, returnHeaders: true });
  if (!response) return { account: null, cookies: headers.getSetCookie() };
  const { id, email } = response.user;
  return {
    account: { id, email, admin: email.toLowerCase() === env.ADMIN_EMAIL.toLowerCase() },
    cookies: headers.getSetCookie(),
  };
}

/** For pages. The layout and the page itself share one answer. */
export const pageAccount = cache(async () => (await visitorOf(await headers())).account);

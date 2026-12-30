import type { Account } from "./types";

/**
 * Who is signed in, for code outside React. The server writes it on <html>, and signing in or out
 * loads the page again, so it does not change while a page is open.
 */
export function currentAccount(): Account | null {
  const written = globalThis.document?.documentElement.dataset.account;
  return written ? (JSON.parse(written) as Account) : null;
}

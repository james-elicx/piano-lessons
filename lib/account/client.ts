/** Shown to people as it is. */
const MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "The email address or the password is not right.",
  INVALID_EMAIL: "This is not an email address.",
  USER_ALREADY_EXISTS: "There is an account with this email address already. Sign in instead.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL:
    "There is an account with this email address already. Sign in instead.",
  PASSWORD_TOO_SHORT: "The password needs at least 8 characters.",
  PASSWORD_TOO_LONG: "The password can have at most 128 characters.",
};

async function post(path: string, body: object) {
  const response = await fetch(`/api/auth/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null);
  if (response?.ok) return;
  if (response?.status === 429) throw new Error("Too many tries. Wait a minute, then try again.");
  const { code } = ((await response?.json().catch(() => null)) ?? {}) as { code?: string };
  throw new Error(
    MESSAGES[code ?? ""] ?? "That did not work. Check your connection and try again.",
  );
}

export const signIn = (email: string, password: string) =>
  post("sign-in/email", { email, password });

/** Also signs in. */
export const signUp = (email: string, password: string) =>
  // An account has to have a name. The app never shows it.
  post("sign-up/email", { email, password, name: email.split("@")[0] });

export const signOut = () => post("sign-out", {});

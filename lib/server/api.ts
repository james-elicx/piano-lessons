import type { Account } from "@/lib/account/types";
import { visitorOf } from "./account";

/** Ends a request. `message` is shown to people as it is. */
export class Refusal extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = () => new Refusal(404, "This is not there, or not yours to see.");

export interface Call {
  request: Request;
  account: Account | null;
  /** The part of the address in square brackets, if there is one. */
  id: string;
}

type Route = (
  request: Request,
  context: { params: Promise<{ id?: string } | null> },
) => Promise<Response>;

/** A route handler that knows who is asking and turns a `Refusal` into an answer. */
export function route(handle: (call: Call) => Promise<Response>): Route {
  return async (request, { params }) => {
    try {
      if (request.method !== "GET") mustBeOurs(request);
      const [{ account, cookies }, named] = await Promise.all([visitorOf(request.headers), params]);
      const response = await handle({ request, account, id: named?.id ?? "" });
      // Never with something a cache may give to somebody else.
      if (!response.headers.get("cache-control")?.startsWith("public"))
        for (const cookie of cookies) response.headers.append("set-cookie", cookie);
      return response;
    } catch (error) {
      if (error instanceof Refusal)
        return Response.json({ error: error.message }, { status: error.status });
      console.error(`${request.method} ${new URL(request.url).pathname} failed`, error);
      return Response.json(
        { error: "Something went wrong on the server. Try again." },
        { status: 500 },
      );
    }
  };
}

/** The same, for people who are signed in. */
export const signedIn = (handle: (call: Call & { account: Account }) => Promise<Response>) =>
  route((call) => {
    if (!call.account) throw new Refusal(401, "You are signed out. Sign in and try again.");
    return handle({ ...call, account: call.account });
  });

/** Another site must not make changes with the cookies of someone who is signed in here. */
function mustBeOurs(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin)
    throw new Refusal(403, "This request came from another site.");
}

export async function jsonOf(request: Request): Promise<Record<string, unknown>> {
  const body: unknown = await request.json().catch(() => null);
  if (typeof body !== "object" || body === null || Array.isArray(body))
    throw new Refusal(400, "This request could not be read.");
  return body as Record<string, unknown>;
}

export const done = () => new Response(null, { status: 204 });

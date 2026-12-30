import { StorageError } from "./db";

const UNREACHABLE = "The server could not be reached. Check your connection and try again.";

/** An answer that is not a success. `message` can be shown as it is. */
export class ApiError extends StorageError {
  constructor(
    message: string,
    /** 0 when there was no answer at all. */
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function api(url: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch {
    throw new ApiError(UNREACHABLE, 0);
  }
  if (response.ok) return response;
  const { error } = (await response.json().catch(() => ({}))) as { error?: string };
  throw new ApiError(error ?? UNREACHABLE, response.status);
}

export const get = async <T>(url: string) => (await api(url)).json() as Promise<T>;

export const send = (method: "POST" | "PUT" | "PATCH" | "DELETE", url: string, body?: object) =>
  api(url, {
    method,
    // Goes through even when the page is closed right after.
    keepalive: true,
    ...(body && {
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  });

/** Null for what is not there. */
export const orNull = (error: unknown) => {
  if (error instanceof ApiError && error.status === 404) return null;
  throw error;
};

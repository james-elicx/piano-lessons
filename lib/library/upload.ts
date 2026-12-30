// Sends scores to the server, one or thousands.
import type { ImportWarning } from "@/lib/score/types";
import { explain, type Failure, type ReadableFile, UNREADABLE } from "./add-file";
import { api, ApiError, send } from "./api";
import { type CataloguePiece, isOpenLicence } from "./catalogue";
import { unpackScore } from "./packed";
import type { ScoreDetails } from "./score-info";

/** Who can see the scores. `open` is everyone, but only for those with a confirmed open licence. */
export type Audience = "me" | "everyone" | "open";

export type UploadOutcome =
  | {
      ok: true;
      id: string;
      title: string;
      public: boolean;
      /** It was there already, from an earlier upload. */
      existing: boolean;
      /** It took the place of an older version, which keeps its progress and favourites. */
      updated: boolean;
      warnings: ImportWarning[];
    }
  | Failure;

interface Known {
  hash: string;
  id: string;
  title: string;
  public: boolean;
}

/** Asked about, and then sent, together. */
const BATCH = 200;
const AT_ONCE = 6;

/** Files that were sent before are not sent again, so a stopped upload carries on where it was. */
export async function uploadFiles<F extends ReadableFile>(
  files: readonly F[],
  {
    audience,
    signal,
    onOutcome,
  }: {
    audience: Audience;
    signal: AbortSignal;
    onOutcome: (file: F, outcome: UploadOutcome) => void;
  },
): Promise<void> {
  for (let start = 0; start < files.length && !signal.aborted; start += BATCH) {
    const batch: { file: F; bytes: ArrayBuffer; hash: string }[] = [];
    await inParallel(files.slice(start, start + BATCH), signal, async (file) => {
      try {
        const bytes = await file.arrayBuffer();
        batch.push({ file, bytes, hash: await hashOf(bytes) });
      } catch {
        onOutcome(file, UNREADABLE);
      }
    });
    if (!batch.length || signal.aborted) continue;
    // Not knowing only means sending more than needed: the server recognises files too.
    const response = await send("POST", "/api/scores/known", {
      hashes: batch.map(({ hash }) => hash),
    }).catch(() => null);
    const known = new Map(
      ((await response?.json()) as Known[] | undefined)?.map((score) => [score.hash, score]),
    );
    await inParallel(batch, signal, async ({ file, bytes, hash }) => {
      const before = known.get(hash);
      const outcome = await (
        before ? again(before, audience) : upload(file.name, bytes, audience)
      ).catch((error: unknown) => explain(error, file.name));
      onOutcome(file, outcome);
    });
  }
}

/** Only a plain "everyone" makes a score public that was private: someone may have had a reason. */
async function again(score: Known, audience: Audience): Promise<UploadOutcome> {
  const publish = audience === "everyone" && !score.public;
  if (publish) await send("PATCH", `/api/scores/${score.id}`, { public: true });
  return {
    ok: true,
    id: score.id,
    title: score.title,
    public: score.public || publish,
    existing: true,
    updated: false,
    warnings: [],
  };
}

async function upload(
  name: string,
  bytes: ArrayBuffer,
  audience: Audience,
): Promise<UploadOutcome> {
  const { details, warnings } = await describe(name, bytes);
  const form = new FormData();
  form.set("file", new Blob([bytes]));
  form.set("details", JSON.stringify(details));
  const isPublic = audience === "everyone" || (audience === "open" && isOpenLicence(details.info));
  form.set("public", String(isPublic));
  const { piece, existing, updated } = await patiently(async () => {
    const response = await api("/api/scores", { method: "POST", body: form });
    return (await response.json()) as {
      piece: CataloguePiece;
      existing: boolean;
      updated: boolean;
    };
  });
  // It stays as visible as the older version was, so asking for everyone is a change of its own.
  if (updated && audience === "everyone" && !piece.public) {
    await send("PATCH", `/api/scores/${piece.id}`, { public: true });
    piece.public = true;
  }
  return {
    ok: true,
    id: piece.id,
    title: piece.title,
    public: Boolean(piece.public),
    existing,
    updated,
    warnings,
  };
}

/** What a packed score says about itself, or else what reading the music tells. */
async function describe(
  name: string,
  bytes: ArrayBuffer,
): Promise<{ details: ScoreDetails; warnings: ImportWarning[] }> {
  const packed = unpackScore(new Uint8Array(bytes));
  if (packed) {
    const { cover: _, ...details } = packed;
    return { details, warnings: [] };
  }
  const [{ importFile }, { levelOf }, { entryFor }] = await Promise.all([
    import("@/lib/import"),
    import("@/lib/lesson/level"),
    import("./summary"),
  ]);
  const imported = await importFile(name, bytes);
  const { title, composer, bars, seconds } = entryFor(imported, "", 0);
  return {
    details: {
      title,
      composer,
      info: {
        source: "upload",
        arranger: "",
        level: levelOf(imported.score),
        bars,
        seconds: Math.round(seconds),
        genres: [],
      },
    },
    warnings: imported.score.warnings,
  };
}

const hashOf = async (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

/** Among thousands of requests a few fail for no reason of their own. */
async function patiently<T>(work: () => Promise<T>): Promise<T> {
  for (const wait of [1000, 4000, 10_000]) {
    try {
      return await work();
    } catch (error) {
      const temporary =
        error instanceof ApiError && [0, 429, 500, 502, 503, 504].includes(error.status);
      if (!temporary) throw error;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
  return work();
}

async function inParallel<T>(
  list: readonly T[],
  signal: AbortSignal,
  work: (item: T) => Promise<void>,
) {
  const rest = list.values();
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (const item of rest) {
        if (signal.aborted) return;
        await work(item);
      }
    }),
  );
}

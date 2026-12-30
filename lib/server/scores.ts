import { env, waitUntil } from "cloudflare:workers";
import type { Account } from "@/lib/account/types";
import { COVER_ART, coloursOf, drawCoverArt } from "@/lib/cover/draw";
import { openingIn } from "@/lib/cover/opening-in";
import type { CataloguePiece } from "@/lib/library/catalogue";
import { joinStarts, type ListStart, startOf } from "@/lib/library/first-view";
import type { ScoreDetails } from "@/lib/library/score-info";
import { notFound, Refusal } from "./api";

interface ScoreRow {
  id: string;
  ownerId: string;
  public: number;
  hash: string;
  title: string;
  composer: string;
  info: string;
}

const COLUMNS = "id, ownerId, public, hash, title, composer, info";

/** The list of what everyone can see. Any other list is called after the user it belongs to. */
const PUBLIC = "public";
/** Goes up when pieces look different in a list, or another order comes first, so browsers and caches do not keep the old look. */
const LIST_FORMAT = 2;

/** Far above any piano score: the largest of ten thousand is half a megabyte. */
export const MOST_BYTES = 10 * 1024 * 1024;
/** For everyone but the admin, so one account cannot fill the storage. */
const MOST_SCORES = 500;
const MOST_STORED = 250 * 1024 * 1024;

const fileKey = (id: string) => `scores/${id}`;
/** Pictures from before covers were drawn from the notes. They go with their score. */
const oldCoverKey = (id: string) => `covers/${id}`;

/** `info` is JSON already. With thousands of rows, taking it apart to put it together again is slow. */
const pieceJson = ({ id, title, composer, info, public: shared }: ScoreRow) =>
  `${JSON.stringify({
    id,
    title,
    composer,
    ...(shared && { public: true }),
  }).slice(0, -1)},${info.slice(1)}`;

const pieceOf = (row: ScoreRow) => JSON.parse(pieceJson(row)) as CataloguePiece;

const changedList = (list: string) =>
  env.DB.prepare(
    `insert into listVersion (list, version) values (?, 1)
     on conflict (list) do update set version = version + 1`,
  ).bind(list);

const listRows = async (list: string) => {
  const { results } = await (
    list === PUBLIC
      ? env.DB.prepare(`select ${COLUMNS} from score where public = 1 order by createdAt`)
      : // Uploads only their owner can see. The others are in the public list.
        env.DB.prepare(`select ${COLUMNS} from score where ownerId = ? and public = 0`).bind(list)
  ).all<ScoreRow>();
  return results;
};

const versionOf = async (list: string) =>
  (await env.DB.prepare("select version from listVersion where list = ?")
    .bind(list)
    .first<number>("version")) ?? 0;

/** Only read again when it has changed since the browser, or this data centre, last had it. */
async function listOf(list: string, request: Request) {
  const version = await versionOf(list);
  const etag = `W/"${LIST_FORMAT}-${version}"`;
  // The browser asks every time, which costs one row, and mostly hears that nothing changed.
  const headers = {
    etag,
    "cache-control": list === PUBLIC ? "public, no-cache" : "private, no-cache",
  };
  if (request.headers.get("if-none-match") === etag)
    return new Response(null, { status: 304, headers });

  const read = async () => new Response(`[${(await listRows(list)).map(pieceJson).join(",")}]`);
  const { body } =
    list === PUBLIC ? await cached(`list/${LIST_FORMAT}/${version}`, read) : await read();
  return new Response(body, { headers: { ...headers, "content-type": "application/json" } });
}

export const publicList = (request: Request) => listOf(PUBLIC, request);
export const ownList = (request: Request, { id }: Account) => listOf(id, request);

/** Kept until the list changes: finding out what comes first means reading all of it. */
async function listStart(list: string): Promise<ListStart> {
  const name = `start/${LIST_FORMAT}/${list}/${await versionOf(list)}`;
  const start = await cached(name, async () =>
    Response.json(startOf((await listRows(list)).map(pieceOf))),
  );
  return start.json();
}

/** Far more than a row shows. */
const MOST_FAVOURITES = 60;

/** The beginning of everything this visitor can see, with their favourites and all they have opened. */
export async function visibleStart(account: Account | null): Promise<ListStart> {
  if (!account) return listStart(PUBLIC);
  const [everyones, own, opened] = await Promise.all([
    listStart(PUBLIC),
    listStart(account.id),
    env.DB.prepare(
      `select ${COLUMNS} from score
       where (public = 1 or ownerId = ?1) and id in (
         select scoreId from piece where userId = ?1
         union select key from (
           -- "/api/scores/<id>/file", see favouriteKey in lib/library/browse.ts.
           select substr(key, 13, length(key) - 17) as key from favourite
           where userId = ?1 and key like '/api/scores/%/file'
           order by createdAt desc limit ${MOST_FAVOURITES}
         )
       )`,
    )
      .bind(account.id)
      .all<ScoreRow>(),
  ]);
  return joinStarts([everyones, own], opened.results.map(pieceOf));
}

/** In the cache of the data centre. The address is not one anybody can ask for from outside. */
async function cached(name: string, read: () => Promise<Response>): Promise<Response> {
  const key = `https://cache.piano-lessons.internal/${name}`;
  const { default: cache } = caches as unknown as { default: Cache };
  const known = await cache.match(key);
  if (known) return known;
  const fresh = await read();
  const kept = new Response(fresh.clone().body, {
    headers: { "cache-control": "public, max-age=2592000" },
  });
  waitUntil(cache.put(key, kept).catch(() => {}));
  return fresh;
}

const isOwner = (row: ScoreRow, account: Account | null) => row.ownerId === account?.id;

/** Throws the same for a score that is not there and for one that is somebody else's. */
async function visible(id: string, account: Account | null): Promise<ScoreRow> {
  const row = await env.DB.prepare(`select ${COLUMNS} from score where id = ?`)
    .bind(id)
    .first<ScoreRow>();
  if (!row || (!row.public && !isOwner(row, account))) throw notFound();
  return row;
}

/** An admin looks after what is public, whoever uploaded it, but does not see private uploads. */
async function changeable(id: string, account: Account): Promise<ScoreRow> {
  const row = await visible(id, account);
  if (!isOwner(row, account) && !account.admin) throw notFound();
  return row;
}

export const scoreOf = async (id: string, account: Account | null) =>
  pieceOf(await visible(id, account));

const contentHeaders = (row: ScoreRow, etag: string) =>
  new Headers({
    etag: `"${etag}"`,
    "cache-control": row.public ? "public, max-age=31536000, immutable" : "private, max-age=3600",
    "x-content-type-options": "nosniff",
  });
const isKnown = (request: Request, headers: Headers) =>
  request.headers.get("if-none-match") === headers.get("etag");

/** The bytes never change, so they only come out of R2 when no cache has them. */
const fileOf = (id: string) =>
  cached(`file/${id}`, async () => {
    const object = await env.SCORES.get(fileKey(id));
    if (!object) throw notFound();
    return new Response(object.body);
  });

export async function contentOf(id: string, account: Account | null, request: Request) {
  const row = await visible(id, account);
  const headers = contentHeaders(row, row.hash);
  if (isKnown(request, headers)) return new Response(null, { status: 304, headers });
  const { body } = await fileOf(id);
  headers.set("content-type", "application/octet-stream");
  headers.set("content-disposition", "attachment");
  return new Response(body, { headers });
}

/** Drawn from the first notes when somebody first looks, and then kept like the file. */
export async function coverOf(id: string, account: Account | null, request: Request) {
  const row = await visible(id, account);
  const look = `${COVER_ART}-${coloursOf(row.composer)}`;
  const headers = contentHeaders(row, `${look}-${row.hash}`);
  if (isKnown(request, headers)) return new Response(null, { status: 304, headers });
  const { body } = await cached(`cover/${look}/${id}`, async () => {
    const bytes = new Uint8Array(await (await fileOf(id)).arrayBuffer());
    return new Response(drawCoverArt(await openingIn(bytes), row.composer));
  });
  headers.set("content-type", "image/svg+xml");
  return new Response(body, { headers });
}

const hex = (bytes: ArrayBuffer | Uint8Array) =>
  Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");

export interface Upload extends ScoreDetails {
  file: ArrayBuffer;
  public: boolean;
}

/** The same file twice is one score. */
export async function addScore(
  { file, title, composer, info, ...upload }: Upload,
  account: Account,
): Promise<{ piece: CataloguePiece; existing: boolean }> {
  if (upload.public && !account.admin)
    throw new Refusal(403, "Only an admin can make a score public.");
  if (file.byteLength > MOST_BYTES) throw new Refusal(413, "This file is too large.");
  if (!looksLikeMusic(new Uint8Array(file)))
    throw new Refusal(415, "This is not a MusicXML or MIDI file.");

  const hash = hex(await crypto.subtle.digest("SHA-256", file));
  const same = () =>
    env.DB.prepare(`select ${COLUMNS} from score where ownerId = ? and hash = ?`)
      .bind(account.id, hash)
      .first<ScoreRow>();
  const known = await same();
  if (known) return { piece: pieceOf(known), existing: true };
  if (!account.admin) await mustHaveRoom(account, file.byteLength);

  const id = hex(crypto.getRandomValues(new Uint8Array(10)));
  await env.SCORES.put(fileKey(id), file);
  const now = Date.now();
  try {
    await env.DB.batch([
      env.DB.prepare(
        `insert into score
           (id, ownerId, public, hash, size, title, composer, info, createdAt, updatedAt)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        id,
        account.id,
        Number(upload.public),
        hash,
        file.byteLength,
        title,
        composer,
        JSON.stringify(info),
        now,
        now,
      ),
      changedList(upload.public ? PUBLIC : account.id),
    ]);
  } catch (error) {
    await env.SCORES.delete(fileKey(id));
    // Sent twice at the same time: the other one was first.
    const first = await same();
    if (first) return { piece: pieceOf(first), existing: true };
    throw error;
  }
  return { piece: await scoreOf(id, account), existing: false };
}

async function mustHaveRoom({ id }: Account, size: number) {
  const used = await env.DB.prepare(
    "select count(*) as scores, coalesce(sum(size), 0) as bytes from score where ownerId = ?",
  )
    .bind(id)
    .first<{ scores: number; bytes: number }>();
  if (used && (used.scores >= MOST_SCORES || used.bytes + size > MOST_STORED))
    throw new Refusal(
      507,
      "There is no room left for more scores. Delete one you no longer need, then try again.",
    );
}

/** The browser has read it already. This only keeps out what is plainly something else. */
function looksLikeMusic(bytes: Uint8Array): boolean {
  const start = String.fromCharCode(...bytes.subarray(0, 12));
  if (["PK\u0003\u0004", "MThd", "RIFF"].some((kind) => start.startsWith(kind))) return true;
  // With or without a byte order mark, in UTF-8 or UTF-16.
  return start.replace(/[\0\xef\xbb\xbf\xfe\xff\s]/g, "").startsWith("<");
}

/** Which of these files this user has uploaded already, by hash. */
export async function knownScores(hashes: string[], { id }: Account) {
  const { results } = await env.DB.prepare(
    `select hash, id, title, public from score
     where ownerId = ? and hash in (select value from json_each(?))`,
  )
    .bind(id, JSON.stringify(hashes))
    .all<{ hash: string; id: string; title: string; public: number }>();
  return results.map((row) => ({ ...row, public: Boolean(row.public) }));
}

export async function changeScore(
  id: string,
  change: { title?: string; composer?: string; public?: boolean },
  account: Account,
) {
  const row = await changeable(id, account);
  if (change.public !== undefined && !account.admin)
    throw new Refusal(403, "Only an admin can make a score public or private.");
  await env.DB.batch([
    env.DB.prepare(
      "update score set title = ?, composer = ?, public = ?, updatedAt = ? where id = ?",
    ).bind(
      change.title || row.title,
      change.composer ?? row.composer,
      Number(change.public ?? row.public),
      Date.now(),
      id,
    ),
    changedList(PUBLIC),
    changedList(row.ownerId),
  ]);
}

/** Goes for everyone, with the progress people made in it. */
export async function deleteScore(id: string, account: Account) {
  const row = await changeable(id, account);
  await env.DB.batch([
    env.DB.prepare("delete from score where id = ?").bind(id),
    changedList(PUBLIC),
    changedList(row.ownerId),
  ]);
  await env.SCORES.delete([fileKey(id), oldCoverKey(id)]);
}

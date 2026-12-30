import { env, waitUntil } from "cloudflare:workers";
import type { Account } from "@/lib/account/types";
import { COVER_ART, coloursOf, drawCoverArt } from "@/lib/cover/draw";
import { openingIn } from "@/lib/cover/opening-in";
import type { CataloguePiece } from "@/lib/library/catalogue";
import { joinStarts, type ListStart, startOf } from "@/lib/library/first-view";
import { readDetails, type ScoreDetails } from "@/lib/library/score-info";
import { notFound, Refusal } from "./api";

interface ScoreRow {
  id: string;
  ownerId: string;
  public: number;
  hash: string;
  /** Set when a newer version took the place of the first file. */
  revision: string | null;
  title: string;
  composer: string;
  info: string;
}

const COLUMNS = "id, ownerId, public, hash, revision, title, composer, info";

/** The list of what everyone can see. Any other list is called after the user it belongs to. */
const PUBLIC = "public";
/**
 * Goes up when pieces look different in a list, another order comes first or something else is counted,
 * so browsers and caches do not keep the old look.
 */
const LIST_FORMAT = 3;

/** Far above any piano score: the largest of ten thousand is half a megabyte. */
export const MOST_BYTES = 10 * 1024 * 1024;
/** For everyone but the admin, so one account cannot fill the storage. */
const MOST_SCORES = 500;
const MOST_STORED = 250 * 1024 * 1024;

type FileName = Pick<ScoreRow, "id" | "revision">;
/** Another file always has another name, so a cache never has the wrong one. */
const fileName = ({ id, revision }: FileName) => (revision ? `${id}-${revision}` : id);
const fileKey = (file: FileName) => `scores/${fileName(file)}`;
/** Pictures from before covers were drawn from the notes. They go with their score. */
const oldCoverKey = (id: string) => `covers/${id}`;

/** `info` is JSON already. With thousands of rows, taking it apart to put it together again is slow. */
const pieceJson = ({ id, title, composer, info, revision, public: shared }: ScoreRow) =>
  `${JSON.stringify({
    id,
    title,
    composer,
    ...(shared && { public: true }),
    ...(revision && { revision }),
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

const contentHeaders = (etag: string, caching: string) =>
  new Headers({
    etag: `"${etag}"`,
    "cache-control": caching,
    "x-content-type-options": "nosniff",
  });
const isKnown = (request: Request, headers: Headers) =>
  request.headers.get("if-none-match") === headers.get("etag");

/** What is under a name never changes, so it only comes out of R2 when no cache has it. */
const fileOf = (file: FileName) =>
  cached(`file/${fileName(file)}`, async () => {
    const object = await env.SCORES.get(fileKey(file));
    if (!object) throw notFound();
    return new Response(object.body);
  });

export async function contentOf(id: string, account: Account | null, request: Request) {
  const row = await visible(id, account);
  // The address stays the same when a newer version comes, so the browser asks if it has the latest.
  const headers = contentHeaders(row.hash, `${row.public ? "public" : "private"}, no-cache`);
  if (isKnown(request, headers)) return new Response(null, { status: 304, headers });
  const { body } = await fileOf(row);
  headers.set("content-type", "application/octet-stream");
  headers.set("content-disposition", "attachment");
  return new Response(body, { headers });
}

/** Drawn from the first notes when somebody first looks, and then kept like the file. */
export async function coverOf(id: string, account: Account | null, request: Request) {
  const row = await visible(id, account);
  const look = `${COVER_ART}-${coloursOf(row.composer)}`;
  // Everything the picture depends on is in its address, see scoreCover in lib/library/catalogue.ts.
  const headers = contentHeaders(
    `${look}-${row.hash}`,
    row.public ? "public, max-age=31536000, immutable" : "private, max-age=3600",
  );
  if (isKnown(request, headers)) return new Response(null, { status: 304, headers });
  const { body } = await cached(`cover/${look}/${fileName(row)}`, async () => {
    const bytes = new Uint8Array(await (await fileOf(row)).arrayBuffer());
    return new Response(drawCoverArt(await openingIn(bytes), row.composer));
  });
  headers.set("content-type", "image/svg+xml");
  return new Response(body, { headers });
}

const randomHex = (length: number) => hex(crypto.getRandomValues(new Uint8Array(length)));
const hex = (bytes: ArrayBuffer | Uint8Array) =>
  Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");

export interface Upload extends ScoreDetails {
  file: ArrayBuffer;
  public: boolean;
}

export interface Added {
  piece: CataloguePiece;
  /** This very file was there already. */
  existing: boolean;
  /** An older version was there, and this file took its place. */
  updated: boolean;
}

/** The same file twice is one score, and so is a newer version of a piece from the same place. */
export async function addScore(
  { file, title, composer, info, ...upload }: Upload,
  account: Account,
): Promise<Added> {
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
  const there = (row: ScoreRow): Added => ({ piece: pieceOf(row), existing: true, updated: false });
  const known = await same();
  if (known) return there(known);
  const older = await olderVersion(info, account);
  if (older) {
    if (!account.admin) await mustHaveRoom(account, file.byteLength - older.size, 0);
    if (await replaceFile(older, { file, hash, info }))
      return { piece: await scoreOf(older.id, account), existing: false, updated: true };
    // Something else happened to it at the same time: most likely the same file, sent twice.
    const first = await same();
    if (first) return there(first);
    throw new Refusal(503, "This score was being changed. Try again.");
  }
  if (!account.admin) await mustHaveRoom(account, file.byteLength);

  const id = randomHex(10);
  const key = fileKey({ id, revision: null });
  await env.SCORES.put(key, file);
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
    await env.SCORES.delete(key);
    // Sent twice at the same time: the other one was first.
    const first = await same();
    if (first) return there(first);
    throw error;
  }
  return { piece: await scoreOf(id, account), existing: false, updated: false };
}

type OlderVersion = ScoreRow & { size: number };

/** Only for pieces with an `origin`. A file somebody made says nothing about what it is a version of. */
async function olderVersion({ source, origin }: ScoreDetails["info"], { id }: Account) {
  if (source === "upload" || !origin) return null;
  return env.DB.prepare(
    `select ${COLUMNS}, size from score
     where ownerId = ? and info ->> '$.source' = ? and info ->> '$.origin' = ?
     order by createdAt limit 1`,
  )
    .bind(id, source, origin)
    .first<OlderVersion>();
}

/**
 * The score keeps its id, and with it everybody's progress and favourites. It also keeps its names and
 * who can see it, because those may have been changed by hand. False when it is no longer what it was.
 */
async function replaceFile(
  older: OlderVersion,
  { file, hash, info }: Pick<Upload, "file" | "info"> & { hash: string },
): Promise<boolean> {
  const newer = { id: older.id, revision: randomHex(5) };
  await env.SCORES.put(fileKey(newer), file);
  let replaced = false;
  try {
    const [{ meta }] = await env.DB.batch([
      env.DB.prepare(
        `update or ignore score set hash = ?, revision = ?, size = ?, info = ?, updatedAt = ?
         where id = ? and hash = ?`,
      ).bind(
        hash,
        newer.revision,
        file.byteLength,
        JSON.stringify(info),
        Date.now(),
        older.id,
        older.hash,
      ),
      // Both, in case it was made public or private just now.
      changedList(PUBLIC),
      changedList(older.ownerId),
    ]);
    replaced = meta.changes > 0;
  } finally {
    // Whichever of the two files is not in use now.
    await env.SCORES.delete(fileKey(replaced ? older : newer));
  }
  return replaced;
}

async function mustHaveRoom({ id }: Account, size: number, scores = 1) {
  const used = await env.DB.prepare(
    "select count(*) as scores, coalesce(sum(size), 0) as bytes from score where ownerId = ?",
  )
    .bind(id)
    .first<{ scores: number; bytes: number }>();
  if (used && (used.scores + scores > MOST_SCORES || used.bytes + size > MOST_STORED))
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

export interface Change {
  title?: string;
  composer?: string;
  public?: boolean;
  /** Not looked at yet: `readDetails` does that. */
  info: Record<string, unknown>;
}

/** What somebody's own file says about itself is theirs to fill in. What a site says stays as it is. */
function changedInfo(row: ScoreRow, change: Change["info"]): string {
  if (!Object.keys(change).length) return row.info;
  const before = JSON.parse(row.info) as ScoreDetails["info"];
  if (before.source !== "upload")
    throw new Refusal(400, "Only the title and the composer of this score can be changed.");
  const read = readDetails({ ...row, info: { ...before, ...change } });
  if (!read) throw new Refusal(400, "These details could not be read.");
  if (change.page && !("page" in read.info))
    throw new Refusal(400, "The link is not an address of a web page.");
  return JSON.stringify(read.info);
}

export async function changeScore(id: string, change: Change, account: Account) {
  const row = await changeable(id, account);
  if (change.public !== undefined && !account.admin)
    throw new Refusal(403, "Only an admin can make a score public or private.");
  await env.DB.batch([
    env.DB.prepare(
      "update score set title = ?, composer = ?, public = ?, info = ?, updatedAt = ? where id = ?",
    ).bind(
      change.title || row.title,
      change.composer ?? row.composer,
      Number(change.public ?? row.public),
      changedInfo(row, change.info),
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
  await env.SCORES.delete([fileKey(row), oldCoverKey(id)]);
}

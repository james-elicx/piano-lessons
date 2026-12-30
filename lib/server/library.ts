import { env } from "cloudflare:workers";
import type { Account } from "@/lib/account/types";
import type { PieceChange, PieceRow, Preferences } from "@/lib/library/remote";
import { DEFAULT_SETTINGS, type PracticeSettings, readSettings } from "@/lib/library/settings";
import { STARTERS } from "@/lib/library/starters";
import type { PieceProgress, StepProgress } from "@/lib/lesson/types";
import { readReading } from "@/lib/reading/progress";
import { Refusal } from "./api";
import { scoreOf } from "./scores";

export async function piecesOf({ id }: Account): Promise<PieceRow[]> {
  const { results } = await env.DB.prepare(
    `select piece.id, piece.addedAt, piece.lastPractisedAt, piece.progress,
            score.title, coalesce(score.composer, '') as composer,
            coalesce(score.info ->> 'bars', 0) as bars,
            coalesce(score.info ->> 'seconds', 0) as seconds,
            score.info ->> 'level' as level
     from piece left join score on score.id = piece.scoreId
     where piece.userId = ?
       -- One that was made private again is hidden, and back when it is public.
       and (piece.scoreId is null or score.public = 1 or score.ownerId = piece.userId)`,
  )
    .bind(id)
    .all<PieceRow>();
  return results;
}

export async function progressOf(
  id: string,
  account: Account,
): Promise<Omit<PieceProgress, "pieceId">> {
  const row = await env.DB.prepare(
    "select steps, lastStepId from piece where userId = ? and id = ?",
  )
    .bind(account.id, id)
    .first<{ steps: string; lastStepId: string | null }>();
  return row
    ? { steps: JSON.parse(row.steps) as PieceProgress["steps"], lastStepId: row.lastStepId }
    : { steps: {}, lastStepId: null };
}

const number = (value: unknown, most = Number.MAX_SAFE_INTEGER) =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(most, Math.max(0, value)) : null;

function readSteps(value: unknown): PieceProgress["steps"] | null {
  if (typeof value !== "object" || value === null) return null;
  const steps: PieceProgress["steps"] = {};
  for (const [id, step] of Object.entries(value).slice(0, 5000)) {
    const from = (step ?? {}) as Partial<Record<keyof StepProgress, unknown>>;
    if (id.length > 100) continue;
    steps[id] = {
      passes: number(from.passes) ?? 0,
      passed: from.passed === true,
      bestAccuracy: number(from.bestAccuracy) ?? 0,
      bestTiming: number(from.bestTiming) ?? 0,
      lastPlayedAt: number(from.lastPlayedAt) ?? 0,
    };
  }
  return steps;
}

/** Adds the piece to this user's when it is not there yet. */
export async function changePiece(
  id: string,
  change: Partial<Record<keyof PieceChange, unknown>>,
  account: Account,
) {
  const starter = STARTERS.some((known) => known.id === id);
  // Throws when there is no such score, or it is not this user's to see.
  if (!starter) await scoreOf(id, account);
  const steps = readSteps(change.steps);
  await env.DB.prepare(
    // In one statement, so saves that cross each other do not undo one another.
    `insert into piece
       (userId, id, scoreId, addedAt, lastPractisedAt, progress, lastStepId, steps)
     values (?1, ?2, ?3, ?4, ?5, coalesce(?6, 0), ?7, coalesce(?8, '{}'))
     on conflict (userId, id) do update set
       lastPractisedAt = coalesce(?5, lastPractisedAt),
       progress = coalesce(?6, progress),
       lastStepId = coalesce(?7, lastStepId),
       steps = json_patch(steps, coalesce(?8, '{}'))`,
  )
    .bind(
      account.id,
      id,
      starter ? null : id,
      number(change.addedAt) ?? Date.now(),
      number(change.practisedAt),
      number(change.share, 1),
      typeof change.lastStepId === "string" ? change.lastStepId.slice(0, 100) : null,
      steps && JSON.stringify(steps),
    )
    .run();
}

export const deletePiece = (id: string, account: Account) =>
  env.DB.prepare("delete from piece where userId = ? and id = ?").bind(account.id, id).run();

export async function favouritesOf({ id }: Account): Promise<string[]> {
  const { results } = await env.DB.prepare(
    "select key from favourite where userId = ? order by createdAt desc",
  )
    .bind(id)
    .all<{ key: string }>();
  return results.map(({ key }) => key);
}

const MOST_FAVOURITES = 5000;

export async function saveFavourite(key: unknown, on: unknown, { id }: Account) {
  if (typeof key !== "string" || !key || key.length > 300)
    throw new Refusal(400, "This request could not be read.");
  await (
    on === true
      ? env.DB.prepare(
          `insert or ignore into favourite (userId, key, createdAt)
           select ?1, ?2, ?3
           where (select count(*) from favourite where userId = ?1) < ?4`,
        ).bind(id, key, Date.now(), MOST_FAVOURITES)
      : env.DB.prepare("delete from favourite where userId = ? and key = ?").bind(id, key)
  ).run();
}

const parsed = (json: string | null | undefined): unknown => (json ? JSON.parse(json) : null);

export async function preferencesOf({ id }: Account): Promise<Preferences> {
  const row = await env.DB.prepare("select settings, reading from preference where userId = ?")
    .bind(id)
    .first<{ settings: string | null; reading: string | null }>();
  return { settings: parsed(row?.settings), reading: parsed(row?.reading) };
}

export async function savePreferences(change: Record<string, unknown>, { id }: Account) {
  const reading = change.reading ? JSON.stringify(readReading(change.reading)) : null;
  if (reading && reading.length > 200_000) throw new Refusal(413, "This is too much to save.");
  await env.DB.prepare(
    `insert into preference (userId, settings, reading) values (?1, ?2, ?3)
     on conflict (userId) do update set
       settings = json_patch(coalesce(settings, '{}'), coalesce(?2, '{}')),
       reading = coalesce(?3, reading)`,
  )
    .bind(id, changedSettings(change.settings), reading)
    .run();
}

/** Only what was sent, with values that make sense. */
function changedSettings(changes: unknown): string | null {
  if (typeof changes !== "object" || changes === null) return null;
  const read = readSettings(changes);
  const known = (Object.keys(DEFAULT_SETTINGS) as (keyof PracticeSettings)[]).filter(
    (key) => key in changes,
  );
  return JSON.stringify(Object.fromEntries(known.map((key) => [key, read[key]])));
}

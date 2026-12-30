import { done, jsonOf, route, signedIn } from "@/lib/server/api";
import { changeScore, deleteScore, scoreOf } from "@/lib/server/scores";

export const GET = route(async ({ id, account }) =>
  Response.json(await scoreOf(id, account), { headers: { "cache-control": "private, no-cache" } }),
);

const name = (value: unknown) =>
  typeof value === "string" ? value.trim().slice(0, 300) : undefined;

const DETAILS = ["arranger", "level", "genres", "page"];

export const PATCH = signedIn(async ({ request, id, account }) => {
  const change = await jsonOf(request);
  await changeScore(
    id,
    {
      title: name(change.title),
      composer: name(change.composer),
      public: typeof change.public === "boolean" ? change.public : undefined,
      info: Object.fromEntries(Object.entries(change).filter(([name]) => DETAILS.includes(name))),
    },
    account,
  );
  return done();
});

export const DELETE = signedIn(async ({ id, account }) => {
  await deleteScore(id, account);
  return done();
});

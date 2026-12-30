import { done, jsonOf, signedIn } from "@/lib/server/api";
import { changePiece, deletePiece, progressOf } from "@/lib/server/library";

export const GET = signedIn(async ({ id, account }) =>
  Response.json(await progressOf(id, account)),
);

export const PUT = signedIn(async ({ request, id, account }) => {
  await changePiece(id, await jsonOf(request), account);
  return done();
});

export const DELETE = signedIn(async ({ id, account }) => {
  await deletePiece(id, account);
  return done();
});

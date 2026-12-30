import { route } from "@/lib/server/api";
import { coverOf } from "@/lib/server/scores";

export const GET = route(({ request, id, account }) => coverOf(id, account, request));

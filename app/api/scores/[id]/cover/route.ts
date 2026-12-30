import { route } from "@/lib/server/api";
import { contentOf } from "@/lib/server/scores";

export const GET = route(({ request, id, account }) => contentOf("cover", id, account, request));

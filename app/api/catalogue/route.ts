import { route } from "@/lib/server/api";
import { publicList } from "@/lib/server/scores";

/** What everyone can see. */
export const GET = route(({ request }) => publicList(request));

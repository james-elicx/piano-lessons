// What `vp dev` uses instead of the real D1 database and secrets, so that starting the app needs no
// Cloudflare account and no set-up.
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { bindings } from "cf/config";

const root = join(import.meta.dirname, "..");

/** The CLI only takes a database by its id. This one is not used anywhere but on this computer. */
const LOCAL_DATABASE = "00000000-0000-4000-8000-000000000001";

/** Tests of the whole app run a server of their own, with accounts and scores apart from yours. */
const testing = process.env.PIANO_TESTING === "1";
export const localState = join(root, testing ? ".cloudflare/e2e" : ".cloudflare/state");
export const localCache = testing ? "node_modules/.vite-e2e" : undefined;

export const localBindings = {
  DB: bindings.d1({ id: LOCAL_DATABASE }),
  ADMIN_EMAIL: bindings.text("admin@example.test"),
  BETTER_AUTH_SECRET: bindings.text("only-for-development-on-this-computer"),
};

/** Brings the local database up to date with migrations/. */
export function migrateLocally() {
  execFileSync(
    join(root, "node_modules/.bin/cf"),
    ["d1", "migrations", "apply", LOCAL_DATABASE, "--local", "--persist-to", localState, "--quiet"],
    { cwd: root, stdio: ["ignore", "ignore", "inherit"] },
  );
}

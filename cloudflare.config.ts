import { bindings, defineConfig, defineWorker } from "cf/config";

export default defineConfig({
  worker: defineWorker({
    name: "piano-lessons",
    entrypoint: "vinext/server/fetch-handler",
    compatibilityDate: "2026-12-27",
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    /** Logs and traces of every request, in the dashboard under Observability. */
    observability: {
      logs: { enabled: true },
      traces: { enabled: true },
    },
    env: {
      ASSETS: bindings.assets(),
      IMAGES: bindings.images(),
      /** Accounts, the index of all scores, and progress. Tables are in migrations/. */
      DB: bindings.d1({ name: "piano-lessons" }),
      /** The score files and their covers. */
      SCORES: bindings.r2({ name: "piano-lessons-scores" }),
      /** The one account that can make scores public. A secret, so the address is not in the code. */
      ADMIN_EMAIL: bindings.secret(),
      /** Signs the session cookies. */
      BETTER_AUTH_SECRET: bindings.secret(),
    },
  }),
});

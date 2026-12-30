import { defineConfig, lazyPlugins, type Plugin } from "vite-plus";
import vinext from "vinext";
import { cloudflare } from "@cloudflare/vite-plugin";
import { imagesOptimizer } from "@vinext/cloudflare/images/images-optimizer";
import { localBindings, localCache, localState, migrateLocally } from "./scripts/local-worker.ts";

/**
 * The sheet engraver runs in a browser worker. The server build emits the same 9 MB file although
 * nothing there loads it, and that alone would exceed the Worker size limit.
 */
const browserWorkersOnly: Plugin = {
  name: "browser-workers-only",
  enforce: "post",
  generateBundle(_options, bundle) {
    if (this.environment.name === "client") return;
    for (const file of Object.keys(bundle)) {
      if (file.includes("/workers/")) delete bundle[file];
    }
  },
};

/** The database is ready before the first page asks for it. */
const localDatabase: Plugin = {
  name: "local-database",
  apply: (_, { command, isPreview }) => command === "serve" && !isPreview,
  config: () => migrateLocally(),
};

export default defineConfig(({ command }) => ({
  staged: {
    "*": "vp check --fix",
  },
  // Copies of the project that agents work in are checked where they are.
  fmt: { ignorePatterns: [".claude/worktrees/**", "vendor/**", "public/**", "**/*.musicxml"] },
  lint: {
    ignorePatterns: [".claude/worktrees/**", "vendor/**"],
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true, typeCheck: true },
  },
  cacheDir: localCache,
  resolve: { alias: { "@": import.meta.dirname } },
  // scripts/catalogue/ writes thousands of files here, which are nothing to the app.
  server: { watch: { ignored: [`${import.meta.dirname}/catalogue/**`] } },
  // Only stops a test that hangs. No test may depend on how fast the computer is.
  test: { include: ["tests/**/*.test.ts"], testTimeout: 60_000 },
  // Unit tests are plain TypeScript: the Worker plugins reject the test runner's environment.
  plugins: lazyPlugins(() =>
    process.env.VITEST
      ? []
      : [
          browserWorkersOnly,
          localDatabase,
          vinext({
            images: { optimizer: imagesOptimizer() },
          }),
          cloudflare({
            viteEnvironment: {
              name: "rsc",
              childEnvironments: ["ssr"],
            },
            persistState: { path: localState },
            config: ({ worker, ...rest }) => ({
              ...rest,
              worker:
                command === "serve"
                  ? { ...worker, env: { ...worker.env, ...localBindings } }
                  : worker,
            }),
          }),
        ],
  ),
}));

// Lets scripts use the app's own importer and engraver, so files made here match what the app does.
import { JSDOM } from "jsdom";
import { createServer } from "vite-plus";

export async function openApp() {
  // The importer and the engraver read XML with the DOM.
  const { window } = new JSDOM();
  Object.assign(globalThis, {
    window,
    document: window.document,
    DOMParser: window.DOMParser,
    XMLSerializer: window.XMLSerializer,
    Node: window.Node,
  });
  // Only for the "@/" paths. It stays away from the cache of a running `vp dev`.
  const server = await createServer({
    configFile: false,
    resolve: { alias: { "@": new URL("..", import.meta.url).pathname } },
    server: { middlewareMode: true, watch: null, ws: false },
    optimizeDeps: { noDiscovery: true },
    cacheDir: "node_modules/.vite-covers",
    appType: "custom",
  });
  return {
    load: <T>(path: string) => server.ssrLoadModule(path) as Promise<T>,
    close: () => server.close(),
  };
}

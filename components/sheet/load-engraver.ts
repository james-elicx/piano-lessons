import { Engraver } from "./engrave";

/** Eight megabytes of WebAssembly: loaded on demand, and never on the server. */
export async function loadEngraver(): Promise<Engraver> {
  const [{ default: createVerovioModule }, { VerovioToolkit }] = await Promise.all([
    import("verovio/wasm"),
    import("verovio/esm"),
  ]);
  return new Engraver(new VerovioToolkit(await createVerovioModule()));
}

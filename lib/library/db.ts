/** The smallest useful layer over IndexedDB: one connection, promises, and plain error messages. */

const NAME = "piano-lessons";
const VERSION = 2;

/**
 * Listing reads only `entries`; the scores in `pieces` are loaded one at a time. `covers` can be made
 * again from the scores.
 */
export type StoreName = "entries" | "pieces" | "progress" | "settings" | "covers";

/** `message` is shown as is. */
export class StorageError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "StorageError";
  }
}

const UNAVAILABLE =
  "This browser is not letting the app save pieces. Leave private browsing or allow site data for this page, then reload.";
const FULL =
  "There is no room left to save this. Delete a piece you no longer need or free some disk space, then try again.";
const BLOCKED =
  "Piano Lessons is open in another tab with an older version. Close that tab, then try again.";
const FAILED = "Your library could not be read or saved. Reload the page and try again.";

export function toStorageError(error: unknown): StorageError {
  if (error instanceof StorageError) return error;
  const name = error instanceof DOMException ? error.name : "";
  const message =
    name === "QuotaExceededError"
      ? FULL
      : name === "SecurityError" || name === "InvalidStateError"
        ? UNAVAILABLE
        : FAILED;
  return new StorageError(message, { cause: error });
}

let connection: Promise<IDBDatabase> | null = null;

function connect(): Promise<IDBDatabase> {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === "undefined") throw new StorageError(UNAVAILABLE);
    const request = indexedDB.open(NAME, VERSION);
    request.onupgradeneeded = ({ oldVersion }) => {
      const db = request.result;
      if (oldVersion < 1) {
        const entries = db.createObjectStore("entries", { keyPath: "id" });
        entries.createIndex("fingerprint", "fingerprint");
        db.createObjectStore("pieces", { keyPath: "id" });
        db.createObjectStore("progress", { keyPath: "pieceId" });
        db.createObjectStore("settings");
      }
      if (oldVersion < 2) db.createObjectStore("covers");
    };
    request.onblocked = () => reject(new StorageError(BLOCKED));
    request.onerror = () => reject(toStorageError(request.error));
    request.onsuccess = () => {
      const db = request.result;
      // Let a newer version in another tab upgrade, and reconnect if the browser drops us.
      db.onversionchange = () => {
        db.close();
        connection = null;
      };
      db.onclose = () => {
        connection = null;
      };
      resolve(db);
    };
  }).catch((error: unknown) => {
    connection = null;
    throw toStorageError(error);
  });
  return connection;
}

/** Turns one request into a promise. Await only these inside `transact`, or the transaction ends. */
export function ask<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Request failed"));
  });
}

/** Runs `work` in one transaction. Resolves once the data is on disk; any failure undoes it all. */
export async function transact<T>(
  stores: StoreName[],
  mode: IDBTransactionMode,
  work: (store: (name: StoreName) => IDBObjectStore) => Promise<T>,
): Promise<T> {
  try {
    const transaction = await begin(stores, mode);
    const done = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error ?? new Error("Transaction aborted"));
    });
    // The reason `work` failed is reported below; the abort that follows must not be unhandled.
    done.catch(() => {});
    try {
      const result = await work((name) => transaction.objectStore(name));
      await done;
      return result;
    } catch (error) {
      try {
        transaction.abort();
      } catch {
        // Already finished or aborted.
      }
      throw transaction.error ?? error;
    }
  } catch (error) {
    throw toStorageError(error);
  }
}

async function begin(stores: StoreName[], mode: IDBTransactionMode) {
  try {
    return (await connect()).transaction(stores, mode);
  } catch (error) {
    if (!(error instanceof DOMException) || error.name !== "InvalidStateError") throw error;
    // The connection closed between two calls. Open a fresh one, once.
    connection = null;
    return (await connect()).transaction(stores, mode);
  }
}

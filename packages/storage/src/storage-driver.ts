/** Where and how the browser sends a file's bytes: one `PUT` of the whole body. */
type DirectUpload = {
  url: string;
  /**
   * Headers the browser must send with the `PUT`, names in lower case; never ones a browser
   * forbids setting. The browser adds `content-type`, which these may override.
   */
  headers: Record<string, string>;
};

/**
 * Where attached files are kept. The browser never holds a credential: it uploads to and
 * downloads from short-lived links the server issues. Keys are the `storage_path` the database
 * records. `apps/host-next/server/storage.contract.ts` checks every rule below against a real
 * store.
 */
export type StorageDriver = {
  /**
   * A link that accepts exactly `size` bytes for `key` until `expiresInSeconds` have passed. The
   * store must refuse a body of another size, and the link once expired: the upload flow and its
   * cleanup rely on both.
   */
  directUpload(key: string, size: number, expiresInSeconds: number): Promise<DirectUpload>;
  /**
   * A link the browser downloads `key` from, valid `expiresInSeconds`. It must be served as an
   * attachment, never rendered: uploaders choose the stored type.
   */
  downloadUrl(key: string, expiresInSeconds: number): Promise<string>;
  /**
   * Size of a stored object in bytes, as uploaded (never compressed in transit), or null if it
   * doesn't exist. Throws when the store refuses or won't say.
   */
  objectSize(key: string): Promise<number | null>;
  /**
   * Copies the object at `from` to `to`, replacing any there, inside the store: no link ever
   * names `to` for writing, so what a confirmed upload holds can't change. Throws when `from` is
   * missing, or the store refuses or won't say it copied.
   */
  copyObject(from: string, to: string): Promise<void>;
  /**
   * Deletes objects; a key already gone counts as deleted. Resolves with the keys it couldn't
   * delete (the store reported them failed, returned an error or a body it can't read, or didn't
   * respond), for the caller to try again later; never rejects.
   */
  deleteObjects(keys: string[]): Promise<string[]>;
  /**
   * Origins the links above point at, for the CSP's `connect-src`. Runs on every request, so it
   * reads settings only and never calls the store.
   */
  browserOrigins(): string[];
};

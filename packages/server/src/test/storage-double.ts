import type { StorageDriver } from "@copypaste/storage/driver";
import { world } from "./clip-route-state.ts";

/** The file store, recording in `world` what it is asked. */
const store: StorageDriver = {
  directUpload: async (key: string, size: number, seconds: number) => {
    world.uploadLinks.push({ key, size, seconds });
    return { url: "https://store.test/upload", headers: { "x-store-header": "yes" } };
  },
  downloadUrl: async (key: string, seconds: number) => {
    if (world.unsignable.has(key)) throw new Error("storage is down");
    world.downloadLinks.push({ key, seconds });
    return `https://store.test/${key}`;
  },
  objectSize: async (key: string) => {
    if (!world.storeReachable) throw new Error("storage is down");
    world.sizesAsked.push(key);
    return world.nextSizes.length > 0 ? (world.nextSizes.shift() ?? null) : world.storedSize;
  },
  copyObject: async (from: string, to: string) => {
    if (world.uncopyable.has(from)) throw new Error("Storage copy failed (404)");
    world.copiedObjects.push({ from, to });
  },
  deleteObjects: async (keys: string[]) => {
    world.deletedObjects.push({ keys, afterAuthorized: world.authorized.length });
    return keys.filter((key) => world.undeletable.has(key));
  },
  browserOrigins: () => [],
};

/** The file store of a route test's host: `store`, or none while `world.hasFileStore` is false. */
export const storageDouble = (): StorageDriver | null => (world.hasFileStore ? store : null);

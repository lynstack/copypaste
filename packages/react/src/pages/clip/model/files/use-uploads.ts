"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Message } from "#/shared/i18n";
import { errorMessage, taskQueue } from "#/shared/lib";

/** An upload still on screen: queued, in progress, or failed. */
export type Upload = {
  id: string;
  name: string;
  size: number;
  /** Bytes sent so far. */
  loaded: number;
  state: "queued" | "uploading" | "failed";
  error?: Message;
};

/** Uploads one file, reporting bytes sent; should stop when `signal` aborts. */
export type UploadOne = (
  file: File,
  options: { onProgress: (loaded: number) => void; signal: AbortSignal },
) => Promise<void>;

/** Uploads that hold a file slot: all but the failed ones. */
const activeUploadCount = (uploads: readonly Upload[]) =>
  uploads.filter((u) => u.state !== "failed").length;

/** How many files the queue uploads at a time, unless told otherwise. */
export const UPLOADS_AT_ONCE = 3;

/**
 * Upload queue running a few files at a time. Finished uploads leave the list; failed ones stay,
 * with a reason, until retried or dismissed.
 */
export function useUploads(options: { uploadOne: UploadOne; concurrency?: number }) {
  const concurrency = options.concurrency ?? UPLOADS_AT_ONCE;
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [queue] = useState(() => taskQueue(concurrency));
  /** The uploads started or waiting, to stop them. */
  const controllers = useRef(new Map<string, AbortController>());
  /** The file of every upload on the list, so a failed one can be retried. */
  const files = useRef(new Map<string, File>());

  const uploadOneRef = useRef(options.uploadOne);
  useEffect(() => {
    uploadOneRef.current = options.uploadOne;
  });

  const patch = (id: string, change: Partial<Upload>) =>
    setUploads((list) => list.map((u) => (u.id === id ? { ...u, ...change } : u)));
  const drop = (id: string) => {
    files.current.delete(id);
    setUploads((list) => list.filter((u) => u.id !== id));
  };

  const start = useCallback(
    (id: string, file: File) => {
      const controller = new AbortController();
      controllers.current.set(id, controller);
      files.current.set(id, file);
      queue.add(id, async () => {
        patch(id, { state: "uploading" });
        try {
          await uploadOneRef.current(file, {
            onProgress: (loaded) => patch(id, { loaded }),
            signal: controller.signal,
          });
          drop(id);
        } catch (err) {
          if (controller.signal.aborted) drop(id);
          else patch(id, { state: "failed", error: errorMessage(err) });
        } finally {
          controllers.current.delete(id);
        }
      });
    },
    [queue],
  );

  const enqueue = useCallback(
    (list: File[]) => {
      const added = list.map((file) => ({
        file,
        upload: {
          id: crypto.randomUUID(),
          name: file.name,
          size: file.size,
          loaded: 0,
          state: "queued",
        } satisfies Upload,
      }));
      setUploads((prev) => [...prev, ...added.map((a) => a.upload)]);
      for (const { upload, file } of added) start(upload.id, file);
    },
    [start],
  );

  /** Uploads a failed file again. */
  const retry = useCallback(
    (id: string) => {
      const file = files.current.get(id);
      if (!file || controllers.current.has(id)) return;
      patch(id, { state: "queued", loaded: 0, error: undefined });
      start(id, file);
    },
    [start],
  );

  /** Stops an upload (or removes a failed one from the list). */
  const cancel = useCallback(
    (id: string) => {
      queue.remove(id);
      controllers.current.get(id)?.abort();
      controllers.current.delete(id);
      drop(id);
    },
    [queue],
  );

  // Leaving the page cancels whatever is still uploading.
  useEffect(
    () => () => {
      queue.clear();
      for (const controller of controllers.current.values()) controller.abort();
      controllers.current.clear();
      files.current.clear();
    },
    [queue],
  );

  return { uploads, active: activeUploadCount(uploads), enqueue, retry, cancel };
}

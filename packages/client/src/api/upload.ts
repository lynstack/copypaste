import { ApiError } from "./api-error.ts";

/**
 * Puts `body` to a storage link: resolves once storage took it; rejects with an ApiError
 * (`storage` with storage's status, or `offline`), or an AbortError once `signal` aborts.
 * Header names are in lower case: setting one twice would send both values.
 */
export type Upload = (
  url: string,
  body: Blob,
  headers: Record<string, string>,
  options: { onProgress?: (loaded: number) => void; signal?: AbortSignal },
) => Promise<void>;

/** `Upload` through `fetch`, which can't report progress but the whole body once taken. */
export const fetchUpload: Upload = async (url, body, headers, { onProgress, signal }) => {
  signal?.throwIfAborted();
  let res: Response;
  try {
    res = await fetch(url, { method: "PUT", headers, body, signal });
  } catch {
    if (signal?.aborted) throw signal.reason;
    throw new ApiError(0, "offline");
  }
  if (!res.ok) throw new ApiError(res.status, "storage");
  onProgress?.(body.size);
};

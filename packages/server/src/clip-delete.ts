import { deleteClipAsAuthorized } from "@copypaste/db/queries";
import { announce } from "./announce.ts";
import { CHANGED, changeFreshClip } from "./fresh-clip.ts";
import { handle, json, refused } from "./http.ts";
import { once } from "./idempotency.ts";
import { deleteQueuedObjects } from "./queued-objects.ts";
import { parseClipRef } from "./request-parsing.ts";
import type { ServerDeps } from "./server-deps.ts";

/**
 * Deletes the clip, once per `Idempotency-Key`, which it requires (400 without one): a delete
 * retried under its key gets an ok response. The objects of the files it was read with are
 * deleted once the response is sent (`deleteQueuedObjects`), so their room is free at once; the
 * cleanup deletes the rest. Their uploads stay queued and counted until their tombstones fall
 * due, as a link may write one again.
 */
export const removeClip = handle(async (deps: ServerDeps, req: Request) => {
  const ref = parseClipRef(req);
  return once(
    deps,
    req,
    ["delete"],
    async (idempotencyKey) => {
      const { outcome, clip } = await changeFreshClip(deps, req, ref, "delete", async (clip) => {
        const result = await deleteClipAsAuthorized(deps.db(), clip, idempotencyKey);
        if (result.status === "changed") return CHANGED;
        return result;
      });
      if (outcome.status === "gone") throw refused("notFound");
      // A pending upload's stays queued, as an upload begun with its link may still arrive.
      const stored = clip.clip_files.filter((f) => f.uploaded).map((f) => f.storage_path);
      if (stored.length > 0) deps.after(() => deleteQueuedObjects(deps, stored).then());
      announce(deps, ref.slug, outcome.announce_on, { event: "deleted", payload: {} });
      return json({ ok: true });
    },
    // Whatever the name holds now: a delete's record names no version, as no clip is left to
    // have one.
    async () => json({ ok: true }),
  );
});

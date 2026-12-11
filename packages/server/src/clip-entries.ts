import { MAX_PENDING_ENTRIES, MAX_PENDING_ENTRY_BYTES } from "@copypaste/core/limits";
import {
  dropClipEntriesAsAuthorized,
  findClipEntries,
  sendClipEntryAsAuthorized,
} from "@copypaste/db/queries";
import {
  type ClipEntriesResponse,
  type ClipInbox,
  IDEMPOTENCY_KEY_HEADER,
  type ServerClipMessage,
} from "@copypaste/protocol/api";
import { requireActiveClipWithoutText } from "./active-clip.ts";
import { budgetOf, readBudgetOf } from "./address-budget.ts";
import { announce } from "./announce.ts";
import { requireLinkedClip } from "./by-link.ts";
import { assertCan, requesterOf } from "./clip-access.ts";
import { toLinks } from "./clip-links.ts";
import { CHANGED, changeFreshClip, changeUntilSettled } from "./fresh-clip.ts";
import { handle, HttpError, json, refused, refusedByDatabase } from "./http.ts";
import { once } from "./idempotency.ts";
import {
  parseClipRef,
  parseSendEntryBody,
  parseSlug,
  parseTakenEntries,
  readJson,
} from "./request-parsing.ts";
import type { ServerDeps } from "./server-deps.ts";

// What write-only links' holders send into a clip (its entries): sent by the link alone, kept
// apart from the text, and read, merged or dropped by a device holding the clip's name that may
// edit it. A merge rides the append that stores its update (`saveClip`).

/** What tells a clip's devices its entries changed: one sent, or some merged or dropped. */
export const ENTRIES_CHANGED: ServerClipMessage = { event: "entries-changed", payload: {} };

/**
 * What a write-only link's holder is told of the clip it sends into (`ClipInbox`): how to seal
 * an entry for it, and nothing of the clip itself. Renews nothing.
 */
export const getInboxByLink = handle(async (deps: ServerDeps, req: Request) => {
  const { link, clip } = await requireLinkedClip(deps, req, "sendEntries", "check");
  const inbox: ClipInbox = {
    keyId: clip.key_id,
    entryPublicKey: clip.entry_public_key,
    entryKeyMac: link.entry_key_mac,
  };
  return json({ inbox });
});

/**
 * Sends an entry into the clip a write-only link names (`SendEntryRequest`), which moves no
 * version and renews nothing, and tells the clip's devices its entries changed. Carried out once
 * per `Idempotency-Key`, which it requires (400 without one): a retry is answered as sent from
 * its record, by the key alone, whatever became of the link since, as the answer tells nothing
 * of the clip. Refused as `linkGone` once the clip no longer holds the link.
 */
export const sendEntryByLink = handle(async (deps: ServerDeps, req: Request) => {
  const body = parseSendEntryBody(await readJson(req));
  return once(
    deps,
    req,
    ["send_entry"],
    async (idempotencyKey) => {
      // An entry has no id of its own: a copy sent again with no key would be sent twice.
      if (idempotencyKey === null)
        throw new HttpError(400, `Send an ${IDEMPOTENCY_KEY_HEADER} header`);
      const read = () => requireLinkedClip(deps, req, "sendEntries", "check");
      const { outcome } = await changeUntilSettled(await read(), read, async ({ link, clip }) => {
        const sent = {
          linkId: link.link_id,
          keyId: body.keyId,
          entry: body.entry,
          maxEntries: MAX_PENDING_ENTRIES,
          maxBytes: MAX_PENDING_ENTRY_BYTES,
        };
        const result = await sendClipEntryAsAuthorized(
          deps.db(),
          clip,
          sent,
          idempotencyKey,
          budgetOf(deps, req),
        );
        switch (result.status) {
          case "ok":
          // A copy of this request sent the entry first.
          case "replayed":
            return result;
          // Its link turned off, or the clip turned burn-after-read: read again, refused then.
          case "changed":
            return CHANGED;
          case "gone":
            throw refused("linkGone");
          case "encryption":
            throw refused("encryption");
          case "full":
            throw refused("entriesFull");
          case "refused":
            throw refusedByDatabase(result);
        }
      });
      if (outcome.status === "ok") {
        announce(deps, outcome.slug, outcome.announce_on, ENTRIES_CHANGED);
      }
      return json({ sent: true });
    },
    async () => json({ sent: true }),
  );
});

/**
 * The clip's unmerged entries, oldest first, what opens them and the links it held as they were
 * read (`ClipEntriesResponse`), to one that may edit it (`edit`): it merges them into the text.
 * Renews nothing.
 */
export const listClipEntries = handle(async (deps: ServerDeps, req: Request) => {
  const clip = await requireActiveClipWithoutText(deps, req, parseSlug(req));
  assertCan("edit", clip, requesterOf(clip, req));
  const found = await findClipEntries(deps.db(), clip.id, readBudgetOf(deps, req));
  if (found === null) throw refused("notFound");
  const { entry_key: key } = found;
  const listed: ClipEntriesResponse = {
    entryKey: key && {
      keyId: key.key_id,
      publicKey: key.public_key,
      wrappedPrivateKey: key.private_key,
    },
    entries: found.entries.map((e) => ({ seq: e.seq, keyId: e.key_id, entry: e.entry })),
    links: toLinks(found.links),
  };
  return json(listed);
});

/**
 * Drops the entries the request names (`TakenEntries`) from the clip, unmerged, for one that may
 * edit it (`edit`), and tells its devices its entries changed. Refused as `entriesChanged` once
 * another request took any of them, a copy of this one among them: it carries no key, as the
 * device reads the entries again either way.
 */
export const dropClipEntries = handle(async (deps: ServerDeps, req: Request) => {
  const ref = parseClipRef(req);
  const taken = parseTakenEntries(req);
  const { outcome } = await changeFreshClip(deps, req, ref, "edit", async (clip) => {
    const result = await dropClipEntriesAsAuthorized(deps.db(), clip, taken);
    switch (result.status) {
      case "ok":
        return result;
      case "changed":
        return CHANGED;
      case "gone":
        throw refused("notFound");
      case "entriesChanged":
        throw refused("entriesChanged");
    }
  });
  // On the channels of the clip as it dropped them, read under its lock: a drop is conditional
  // on no version, and a link given or turned off since it was read moved them.
  announce(deps, ref.slug, outcome.announce_on, ENTRIES_CHANGED);
  return json({ pendingEntries: outcome.pending_entries });
});

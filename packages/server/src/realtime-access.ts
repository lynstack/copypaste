import { signRealtimeToken } from "@copypaste/protocol/server";
import { findActiveClipWithoutText } from "./active-clip.ts";
import { assertCanWithKey, canSyncLive, requesterOf } from "./clip-access.ts";
import { handle, json, refused } from "./http.ts";
import { channelMark, clipTopics } from "./live-sync/channel-topics.ts";
import { publicSigningKey, signOwnerBadge } from "./live-sync/owner-badge.ts";
import { parseRealtimeBody, parseSlug, readJson } from "./request-parsing.ts";
import type { ServerDeps } from "./server-deps.ts";

/**
 * A short-lived token for the private channels of the clip under the name, or of the free name
 * (waiting there for a clip), to whoever `canDo` (`@copypaste/core`) lets sync live; the creator's
 * device also gets an owner badge for its presence key. On an encrypted clip, a request proving
 * no key that could sync with it gets the clip's notice channel alone (`topic: null`, no badge),
 * to hear the clip change, end or get a new key, and nothing of its text or burning. `forClip`
 * says which clip, so a device showing another one trusts none of what the channels say.
 */
export const grantRealtimeAccess = handle(async (deps: ServerDeps, req: Request) => {
  const slug = parseSlug(req);
  // The body is optional: without it the grant just has no owner badge.
  const body = req.headers.get("content-type")?.includes("json") ? await readJson(req) : {};
  const { presenceKey, deviceKey } = parseRealtimeBody(body);
  const clip = await findActiveClipWithoutText(deps, req, slug);
  const requester = requesterOf(clip, req);
  // Its events, to whoever may sync once proving the key; the clip's own channel, with the proof.
  assertCanWithKey("liveSync", clip, requester);
  const syncs = canSyncLive(clip, requester);
  const liveSync = deps.liveSync();
  if (!liveSync) throw refused("liveSyncUnavailable");

  const signingKey = liveSync.signingKey();
  const topics = clipTopics({ slug, clip }, liveSync.topicSecret());
  // One that may sync only with the key it doesn't prove hears the clip's notices alone.
  const eventsTopic = syncs ? topics.eventsTopic : topics.noticeTopic;
  const topic = syncs ? topics.topic : null;
  // One clock reading, so the token and the owner badge expire in the same second.
  const issuedAt = Date.now();
  const now = Math.floor(issuedAt / 1000);
  const { token, expiresAt } = await signRealtimeToken(
    { topic, eventsTopic, watchTopic: null },
    signingKey,
    now,
  );
  return json({
    topic,
    eventsTopic,
    // Whether it burns, told only with the clip's channel: its notices alone tell one proving none
    // of its key nothing of it. Its key's id is no secret: its locked form names it too.
    forClip: clip && {
      createdAt: clip.created_at,
      burnAfterRead: syncs ? clip.burn_after_read : null,
      keyId: clip.key_id,
      channel: syncs ? channelMark(clip) : null,
    },
    token,
    expiresAt,
    ownerKey: publicSigningKey(signingKey),
    issuedAt,
    ownerBadge:
      requester.owner && topic !== null && presenceKey && deviceKey
        ? signOwnerBadge(topic, presenceKey, deviceKey, signingKey, now)
        : null,
  });
});

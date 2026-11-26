import { signRealtimeToken } from "@copypaste/protocol/server";
import { findActiveClipWithoutText } from "./active-clip.ts";
import { assertCan } from "./clip-access.ts";
import { handle, json, refused } from "./http.ts";
import { clipTopics } from "./live-sync/channel-topics.ts";
import { publicSigningKey, signOwnerBadge } from "./live-sync/owner-badge.ts";
import { isOwner } from "./owner-token.ts";
import { parseRealtimeBody, parseSlug, readJson } from "./request-parsing.ts";
import type { ServerDeps } from "./server-deps.ts";

/**
 * A short-lived token for the private channels of the clip under the name, or of the free name
 * (waiting there for a clip), to whoever `canDo` (`@copypaste/core`) lets sync live; the creator's
 * device also gets an owner badge for its presence key. `forClip` says which, so a device showing
 * another one trusts none of what the channel says.
 */
export const grantRealtimeAccess = handle(async (deps: ServerDeps, req: Request) => {
  const slug = parseSlug(req);
  // The body is optional: without it the grant just has no owner badge.
  const body = req.headers.get("content-type")?.includes("json") ? await readJson(req) : {};
  const { presenceKey, deviceKey } = parseRealtimeBody(body);
  const clip = await findActiveClipWithoutText(deps, slug);
  const owner = clip !== null && isOwner(clip, req);
  assertCan("liveSync", clip, owner);
  const liveSync = deps.liveSync();
  if (!liveSync) throw refused("liveSyncUnavailable");

  const signingKey = liveSync.signingKey();
  const { topic, eventsTopic } = clipTopics({ slug, clip }, liveSync.topicSecret());
  // One clock reading, so the token and the owner badge expire in the same second.
  const issuedAt = Date.now();
  const now = Math.floor(issuedAt / 1000);
  const { token, expiresAt } = await signRealtimeToken({ topic, eventsTopic }, signingKey, now);
  return json({
    topic,
    eventsTopic,
    forClip: clip && { createdAt: clip.created_at, burnAfterRead: clip.burn_after_read },
    token,
    expiresAt,
    ownerKey: publicSigningKey(signingKey),
    issuedAt,
    ownerBadge:
      owner && presenceKey && deviceKey
        ? signOwnerBadge(topic, presenceKey, deviceKey, signingKey, now)
        : null,
  });
});

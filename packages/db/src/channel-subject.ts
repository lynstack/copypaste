import { LINK_KINDS } from "@copypaste/core/access";
import * as v from "valibot";

/**
 * What a clip's live-sync channels are of (`channel_subject_of`): the clip, whether it burns, its
 * key and its links. A write not conditional on the clip's version returns it as read under the
 * clip's lock, before a change of what it holds (`announce_on`), for the API to announce the
 * write on the channels its devices are on.
 */
export const ChannelSubjectRow = v.object({
  id: v.string(),
  burn_after_read: v.boolean(),
  encrypted: v.boolean(),
  key_id: v.nullable(v.string()),
  clip_links: v.array(v.object({ link_id: v.string(), kind: v.picklist(LINK_KINDS) })),
});
export type ChannelSubjectRow = v.InferOutput<typeof ChannelSubjectRow>;

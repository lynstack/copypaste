import type { HeldKey } from "@copypaste/client/sealing";

/**
 * A clip's key as this tab holds it: the clip key (its content key, root secret, links' secrets
 * key and write proof), how this tab opened or made its slot (`opener`), and its slots as the tab
 * last knew them. Held in memory alone: neither the root secret nor a link's secret is ever stored.
 */
export type { HeldKey };

/** The secret of the link `held` was opened or made with; null for a passphrase's or none. */
export const linkSecretOf = (held: Pick<HeldKey, "opener"> | null) =>
  held?.opener.kind === "link" ? held.opener.secret : null;

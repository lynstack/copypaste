"use client";

import { useEffect, useState } from "react";
import { clipKeys } from "#/entities/clip";
import type { KeySlot } from "#/shared/api";
import { type HeldKey, linkSecretOf } from "#/shared/crypto";
import { slotOfKind } from "./key-slot-actions";

/**
 * The secret of the clip's secret link, which the link this device gives (Copy link, Share, the
 * QR code) carries: the one the clip was opened with, else the one sealed beside its link slot
 * under the key `held`, so a device opened by the passphrase gives the full link too; null for a
 * clip with no link, or while its secret opens.
 */
export function useLinkSecret(held: HeldKey | null): string | null {
  const given = linkSecretOf(held);
  const slot = held && given === null ? slotOfKind(held, "link") : null;
  const [opened, setOpened] = useState<{ slot: KeySlot; secret: string | null } | null>(null);
  useEffect(() => {
    if (!held || !slot) return;
    // A secret opened for a slot since replaced must not show for the current one.
    let current = true;
    void clipKeys.linkSecretOf(held, slot).then((secret) => {
      if (current) setOpened({ slot, secret });
    });
    return () => {
      current = false;
    };
  }, [held, slot]);
  if (given !== null) return given;
  return opened && opened.slot === slot ? opened.secret : null;
}

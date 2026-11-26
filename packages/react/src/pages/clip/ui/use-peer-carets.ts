"use client";

import { useSyncExternalStore } from "react";
import type { RemoteCursor } from "#/shared/editor";
import { useMessages } from "#/shared/i18n";
import { deviceColor } from "./panel/device-avatar";
import type { ClipSessionHandle } from "../model/session/use-clip-session";

/**
 * The carets of the other devices on the channel, named and colored as the devices list shows them.
 */
export function usePeerCarets({ session, channel }: ClipSessionHandle): readonly RemoteCursor[] {
  const unknown = useMessages().clip.devices.unknown;
  const { cursors } = session.live;
  const list = useSyncExternalStore(cursors.subscribe, cursors.getSnapshot, cursors.getSnapshot);
  return list.flatMap((cursor) => {
    const device = channel.devices.find((d) => d.key === cursor.key);
    if (!device || device.key === channel.presenceKey) return [];
    return [{ ...cursor, label: device.device || unknown, color: deviceColor(cursor.key) }];
  });
}

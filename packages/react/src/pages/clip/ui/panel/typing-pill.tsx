"use client";

import { useState } from "react";
import { useMessages } from "#/shared/i18n";
import type { ChannelDevice } from "#/shared/realtime";
import { useAnnouncement } from "#/shared/ui";
import { DeviceAvatar } from "./device-avatar";

/**
 * Who else is typing, as a pill the editor floats over its text's bottom left, so nothing on the
 * page moves when it shows. Not a live region, which would interrupt typing; screen readers hear
 * only devices opening and leaving the clip.
 */
export function TypingPill({ devices, selfKey }: { devices: ChannelDevice[]; selfKey: string }) {
  const t = useMessages().clip.devices;
  const others = devices.filter((d) => d.key !== selfKey);
  const typing = others.filter((d) => d.typing);
  const announcement = usePresenceChanges(devices, selfKey, (d) => d.device || t.unknown);
  // By its id: a device that left and came back is read again in the same words.
  useAnnouncement(announcement.text, { key: announcement.id });

  if (typing.length === 0) return null;
  return (
    <p className="flex h-7 items-center gap-2 rounded-full border border-border bg-muted py-0.5 pr-3 pl-1 text-xs text-foreground shadow-raised">
      <span className="flex -space-x-1.5">
        {typing.slice(0, 3).map((d) => (
          <DeviceAvatar key={d.key} device={{ ...d, typing: false }} size="sm" />
        ))}
      </span>
      {t.othersTyping(typing.map((d) => d.device || t.unknown))}
    </p>
  );
}

/**
 * Words for the devices that opened or left the clip since the last list. The first list after
 * joining (or rejoining) only sets who was already here; `devices` is empty while not joined.
 */
function usePresenceChanges(
  devices: ChannelDevice[],
  selfKey: string,
  nameOf: (d: ChannelDevice) => string,
): { text: string; id: number } {
  const t = useMessages().clip.devices;
  const keys = devices.map((d) => d.key).join(" ");
  const [seen, setSeen] = useState({ keys: "", list: [] as ChannelDevice[] });
  const [announcement, setAnnouncement] = useState({ text: "", id: 0 });

  if (seen.keys !== keys) {
    setSeen({ keys, list: devices });
    const joined = seen.list.length > 0 && devices.length > 0;
    if (joined) {
      const had = new Set(seen.list.map((d) => d.key));
      const has = new Set(devices.map((d) => d.key));
      const other = (d: ChannelDevice) => d.key !== selfKey;
      const text = [
        ...devices.filter((d) => other(d) && !had.has(d.key)).map((d) => t.arrived(nameOf(d))),
        ...seen.list.filter((d) => other(d) && !has.has(d.key)).map((d) => t.departed(nameOf(d))),
      ].join(" ");
      if (text) setAnnouncement({ text, id: announcement.id + 1 });
    }
  }
  return announcement;
}

"use client";

import { useState } from "react";
import { useMessages } from "#/shared/i18n";
import type { ChannelDevice } from "#/shared/realtime";
import { DeviceAvatar } from "./device-avatar";

/**
 * Under the editor: who else is typing, on a line that keeps its height while another device is
 * here, so the page doesn't jump. Not a live region, which would interrupt typing; screen readers
 * hear only devices opening and leaving the clip.
 */
export function PresenceLine({ devices, selfKey }: { devices: ChannelDevice[]; selfKey: string }) {
  const t = useMessages().clip.devices;
  const others = devices.filter((d) => d.key !== selfKey);
  const typing = others.filter((d) => d.typing);
  const announcement = usePresenceChanges(devices, selfKey, (d) => d.device || t.unknown);

  return (
    <>
      <span role="status" className="sr-only">
        {/* A new node each time: a screen reader skips text that equals what the region held. */}
        <span key={announcement.id}>{announcement.text}</span>
      </span>
      {others.length > 0 && (
        <p className="-mt-2 flex min-h-6 items-center gap-2 px-1 text-xs text-muted-foreground">
          {typing.length > 0 && (
            <>
              <span className="flex -space-x-1.5">
                {typing.slice(0, 3).map((d) => (
                  <DeviceAvatar key={d.key} device={{ ...d, typing: false }} size="sm" />
                ))}
              </span>
              {t.othersTyping(typing.map((d) => d.device || t.unknown))}
            </>
          )}
        </p>
      )}
    </>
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

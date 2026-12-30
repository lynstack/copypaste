"use client";

import { HelpIcon } from "@lynstack/gom-react/icons/help";
import { TransferIcon } from "@lynstack/gom-react/icons/transfer";
import { useEffect, useId, useRef, useState } from "react";
import { useLocale, useMessages, type Locale, type Messages } from "#/shared/i18n";
import { serverNow } from "#/shared/lib";
import type { ChannelDevice } from "#/shared/realtime";
import { Button, iconButtonVariants, Popover } from "#/shared/ui";
import { DeviceAvatar } from "./device-avatar";
import { ClipQrCode } from "./share-menu";

/** "just now", "3 minutes ago", "2 hours ago", "yesterday", in the page's language. */
function joinedAgo(joinedAt: number, now: number, locale: Locale, m: Messages): string {
  const relativeTime = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const minutes = Math.round((now - joinedAt) / 60_000);
  if (minutes < 1) return m.clip.devices.justNow;
  if (minutes < 60) return relativeTime.format(-minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (hours < 24) return relativeTime.format(-hours, "hour");
  return relativeTime.format(-Math.round(hours / 24), "day");
}

/** This device first, then the owner, then by who joined first. */
function byRelevance(selfKey: string) {
  const rank = (d: ChannelDevice) => (d.key === selfKey ? 0 : d.owner ? 1 : 2);
  return (a: ChannelDevice, b: ChannelDevice) => rank(a) - rank(b) || a.joinedAt - b.joinedAt;
}

/**
 * How many devices are on the clip, in the sheet's Devices row: "Only this device", "3 devices";
 * null while the tab hasn't joined live sync, which is what tells it.
 */
export function useDevicesCount(devices: ChannelDevice[]): string | null {
  const t = useMessages().clip.devices;
  if (devices.length === 0) return null;
  return devices.length === 1 ? t.onlyThisDevice : t.count(devices.length);
}

/** Up to three devices' avatars, overlapping, for the panel row's summary of several. */
export function DeviceStack({ devices }: { devices: ChannelDevice[] }) {
  return (
    <span aria-hidden className="flex -space-x-1.5">
      {devices.slice(0, 3).map((d) => (
        <DeviceAvatar key={d.key} device={{ ...d, typing: false }} size="sm" />
      ))}
    </span>
  );
}

/**
 * The devices on the clip now, this device first, then its creator: each one's name, tagged when
 * it is this one or the creator, and under it whether it is typing and when it joined, which stays
 * current while the list is shown. Where the device names come from sits behind a "?" below.
 */
export function DeviceList({
  devices,
  selfKey,
  selfIsOwner,
  onSend,
  sendNote,
}: {
  devices: ChannelDevice[];
  selfKey: string;
  /** The server told this device it created the clip; it doesn't need to prove it to itself. */
  selfIsOwner: boolean;
  /** Sends the file the person picks to the device at a key; absent where it isn't offered. */
  onSend?: (key: string, file: File) => void;
  /** Said under the list of what sending a file can't do here; null for nothing. */
  sendNote?: string | null;
}) {
  const m = useMessages();
  const t = m.clip.devices;
  const { locale } = useLocale();
  const [now, setNow] = useState(serverNow);
  const titleId = useId();
  const pickRef = useRef<HTMLInputElement>(null);
  const sendingTo = useRef<string | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNow(serverNow()), 30_000);
    return () => clearInterval(id);
  }, []);

  const list = devices
    .map((d) => (d.key === selfKey && selfIsOwner ? { ...d, owner: true } : d))
    .sort(byRelevance(selfKey));

  return (
    <div className="flex flex-col gap-1">
      <p id={titleId} className="sr-only">
        {t.title}
      </p>
      <ul aria-labelledby={titleId} className="flex flex-col">
        {list.map((d) => {
          const self = d.key === selfKey;
          const typing = d.typing && !self;
          return (
            <li key={d.key} className="flex items-center gap-2.5 py-1.5">
              <DeviceAvatar device={d} />
              <span className="flex min-w-0 flex-col text-sm">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate font-medium">{d.device || t.unknown}</span>
                  {self && <span className={DEVICE_TAG}>{t.you}</span>}
                  {d.owner && <span className={DEVICE_TAG}>{t.owner}</span>}
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {typing && <span className="text-success-foreground">{t.typing} · </span>}
                  {t.joined(joinedAgo(d.joinedAt, now, locale, m))}
                </span>
              </span>
              {onSend && !self && (
                <Button
                  variant="secondary"
                  size="xs"
                  className="ml-auto"
                  aria-label={m.clip.transfer.sendTo(d.device || t.unknown)}
                  onClick={() => {
                    sendingTo.current = d.key;
                    pickRef.current?.click();
                  }}
                >
                  <TransferIcon className="size-3.5" />
                  {m.clip.transfer.send}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {onSend && (
        <input
          ref={pickRef}
          type="file"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            const to = sendingTo.current;
            e.target.value = "";
            if (file && to) onSend(to, file);
          }}
        />
      )}
      {sendNote && (
        <p className="flex items-start gap-1.5 rounded-md bg-muted px-2 py-1.5 text-xs text-muted-foreground">
          {sendNote}
        </p>
      )}
      <div className="flex items-center gap-1 text-xs text-muted-foreground">
        {t.namesFrom}
        <Popover
          label={t.namesFrom}
          trigger={<HelpIcon className="size-3.5" />}
          triggerLabel={t.namesFrom}
          triggerClassName={iconButtonVariants({ size: "xs" })}
          align="end"
          className="w-64"
        >
          <p className="p-1.5">{t.footnote}</p>
        </Popover>
      </div>
    </div>
  );
}

/** A device's tag beside its name: this device, its creator. */
const DEVICE_TAG =
  "shrink-0 rounded-full bg-muted px-1.5 py-px text-[0.6875rem] font-semibold text-muted-foreground";

/** What to do while this device is alone on the clip: open it on another, by its QR code. */
export function AloneOnClip({ url }: { url: string }) {
  const m = useMessages();
  return (
    <div className="flex items-center gap-3">
      <ClipQrCode url={url} compact />
      <p className="text-xs text-muted-foreground">{m.clip.devices.alone}</p>
    </div>
  );
}

"use client";

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useLocale, useMessages, type Locale, type Messages } from "#/shared/i18n";
import { serverNow } from "#/shared/lib";
import type { ChannelDevice } from "#/shared/realtime";
import { Badge, badgeVariants, CheckIcon, ChevronDownIcon, Popover } from "#/shared/ui";
import { DeviceAvatar } from "./device-avatar";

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

/** The "N devices" pill, only its avatars on phones; it opens the list of devices on the clip. */
export function DevicesButton({
  devices,
  selfKey,
  selfIsOwner,
  focusWhenGone,
}: {
  devices: ChannelDevice[];
  selfKey: string;
  /** The server told this device it created the clip; it doesn't need to prove it to itself. */
  selfIsOwner: boolean;
  /** Where focus goes if this button disappears while focused, e.g. when the others leave. */
  focusWhenGone: RefObject<HTMLElement | null>;
}) {
  const m = useMessages();
  const t = m.clip.devices;
  const { locale } = useLocale();
  const [now, setNow] = useState(serverNow);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);

  // A layout cleanup runs before the button leaves the DOM, while it can still hold focus.
  useLayoutEffect(
    () => () => {
      if (rootRef.current?.contains(document.activeElement)) focusWhenGone.current?.focus();
    },
    [rootRef, focusWhenGone],
  );

  // Keeps "joined … ago" current while the list is open.
  useEffect(() => {
    if (!open) return;
    const id = setInterval(() => setNow(serverNow()), 30_000);
    return () => clearInterval(id);
  }, [open]);

  const list = devices
    .map((d) => (d.key === selfKey && selfIsOwner ? { ...d, owner: true } : d))
    .sort(byRelevance(selfKey));
  const others = list.filter((d) => d.key !== selfKey);

  return (
    <span ref={rootRef} className="contents">
      <Popover
        className="w-72"
        label={t.title}
        triggerClassName={badgeVariants({ variant: "outline", asButton: true })}
        onOpenChange={(isOpen) => {
          if (isOpen) setNow(serverNow());
          setOpen(isOpen);
        }}
        trigger={
          <>
            {others.length > 0 && (
              // Into the padding, so the button stands as tall as the badges beside it.
              <span className="-my-0.5 flex -space-x-1.5">
                {others.slice(0, 3).map((d) => (
                  <DeviceAvatar key={d.key} device={d} size="sm" />
                ))}
              </span>
            )}
            {/* The avatars alone on phones, so the status line keeps to one line beside it. */}
            <span className="max-sm:sr-only">{t.count(devices.length)}</span>
            <ChevronDownIcon />
          </>
        }
      >
        {/* The panel's name already; shown, not read twice. */}
        <p aria-hidden className="px-2 pt-1 pb-1.5 text-xs font-medium">
          {t.title}
        </p>
        <ul className="flex flex-col">
          {list.map((d) => (
            <li key={d.key} className="flex items-start gap-2.5 rounded-lg px-2 py-1.5">
              <DeviceAvatar device={d} className="mt-0.5" />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium">{d.device || t.unknown}</span>
                  {d.key === selfKey && <Badge variant="secondary">{t.thisDevice}</Badge>}
                  {d.owner && (
                    <Badge>
                      <CheckIcon />
                      {t.owner}
                    </Badge>
                  )}
                </span>
                <span className="text-xs text-muted-foreground">
                  {t.joined(joinedAgo(d.joinedAt, now, locale, m))}
                  {d.typing && d.key !== selfKey && (
                    <>
                      {" · "}
                      <span className="text-foreground">{t.typing}</span>
                    </>
                  )}
                </span>
              </span>
            </li>
          ))}
        </ul>
        <p className="border-t border-border px-2 pt-1.5 pb-1 text-xs text-muted-foreground">
          {t.footnote}
        </p>
      </Popover>
    </span>
  );
}

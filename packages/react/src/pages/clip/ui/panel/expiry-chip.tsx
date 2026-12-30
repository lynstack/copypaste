"use client";

import { ChevronDownIcon } from "@lynstack/gom-react/icons/chevron-down";
import { ClockIcon } from "@lynstack/gom-react/icons/clock";
import { RenewIcon } from "@lynstack/gom-react/icons/renew";
import type { ComponentProps } from "react";
import { useMessages } from "#/shared/i18n";
import { buttonVariants } from "#/shared/ui";
import { SettingPopover } from "../header-settings";
import type { useClipPanel } from "./clip-panel";
import { ExpiryCard, ExpiryShort } from "./expiry-card";
import { PANEL_ROW } from "./panel-rows";

/**
 * The clip's expiry in the header, from `lg`: the time left in few words (`ExpiryShort`), or that
 * it is kept while in use, on a button that opens the expiry's card under it (`ExpiryCard`, which
 * takes its props) as the panel's setting `expiry`. The time takes its phase's color, as the
 * phone's settings button's does. It fades in as the clip is created.
 */
export function ExpiryChip({
  panel,
  ...props
}: Omit<ComponentProps<typeof ExpiryCard>, "framed"> & { panel: ReturnType<typeof useClipPanel> }) {
  const m = useMessages();
  const { expiresAt } = props;
  return (
    <span className="flex shrink-0 transition-opacity duration-200 starting:opacity-0">
      <SettingPopover
        panel={panel}
        rows={[PANEL_ROW.expiry]}
        label={m.clip.panel.expiry}
        trigger={
          <>
            {expiresAt === null ? (
              <>
                <RenewIcon />
                <span className="sr-only">{m.clip.panel.expiry} </span>
                {m.clip.expiry.keptShort}
              </>
            ) : (
              <>
                <ClockIcon />
                <ExpiryShort expiresAt={expiresAt} />
              </>
            )}
            <span className="text-muted-foreground">
              <ChevronDownIcon />
            </span>
          </>
        }
        triggerClassName={buttonVariants({ variant: "outline", className: "tabular-nums" })}
        className="w-80 p-4"
      >
        <ExpiryCard {...props} framed={false} />
      </SettingPopover>
    </span>
  );
}

"use client";

import type { ComponentProps } from "react";
import { useMessages } from "#/shared/i18n";
import { buttonVariants, ChevronDownIcon, ClockIcon, Popover, RenewIcon } from "#/shared/ui";
import { ExpiryCard, ExpiryShort } from "./expiry-card";

/**
 * The clip's expiry in the header, from `lg`: the time left in few words (`ExpiryShort`), or that
 * it is kept while in use, on a button that opens the expiry's card under it (`ExpiryCard`, which
 * takes its props). The time takes its phase's color, as the phone's settings button's does. It
 * fades in as the clip is created.
 */
export function ExpiryChip(props: Omit<ComponentProps<typeof ExpiryCard>, "framed">) {
  const m = useMessages();
  const { expiresAt } = props;
  return (
    <span className="flex shrink-0 transition-opacity duration-200 starting:opacity-0">
      <Popover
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
        align="end"
        className="w-80 p-4"
      >
        <ExpiryCard {...props} framed={false} />
      </Popover>
    </span>
  );
}

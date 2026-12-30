"use client";

import { CopyIcon } from "@lynstack/gom-react/icons/copy";
import { PlusIcon } from "@lynstack/gom-react/icons/plus";
import { type ReactNode, useId, useLayoutEffect, useRef } from "react";
import type { LinkKind } from "#/entities/clip";
import { useMessages, type Message } from "#/shared/i18n";
import { hostRunsLiveSync } from "#/shared/realtime";
import { Button, CopyButton, Spinner, useFocusFallback } from "#/shared/ui";
import { useCancelOnEscape } from "./cancel-on-escape";
import { draftKey, usePanelDraft, usePanelWork } from "./panel-drafts";
import { LINK_ROWS } from "./use-clip-settings";
import type { HolderLinkState, ShownLink } from "../../model/session/use-holder-link";

/** The change asked of one link, said first: a new link in its place, or none. */
type Confirming = { linkId: string; change: "giveAnew" | "turnOff" };

/**
 * A clip's links of `kind`: what they do, each link to copy, and, to its creator (`canManage`),
 * how to give one while the clip has `room` for another (else that the site lets it hold
 * `maxLinks`, fewer than it holds when the limit was lowered since), and how to give a new one in
 * place of each or turn each off, each change that stops a shared one working said first, with
 * the entries that could be lost with it (`waitingLost`). `error` says why the last change wasn't
 * made.
 */
export function HolderLinkControl({
  kind,
  state,
  error,
  canManage,
  room,
  maxLinks,
  waitingLost,
  onGive,
  onGiveAnew,
  onTurnOff,
}: {
  kind: LinkKind;
  state: HolderLinkState;
  error: Message | null;
  canManage: boolean;
  room: boolean;
  /** Null until the site's limits are known. */
  maxLinks: number | null;
  /**
   * How many entries wait in the clip that only a link of this kind opens: once one stops working,
   * a page that hasn't opened them takes them in no more. 0 where none could be lost.
   */
  waitingLost: number;
  /** Each resolves whether the change was made. */
  onGive: () => Promise<boolean>;
  onGiveAnew: (linkId: string) => Promise<boolean>;
  onTurnOff: (linkId: string) => Promise<boolean>;
}) {
  const m = useMessages();
  const t = m.links.panel;
  const ofKind = t.of[kind];
  const [confirming, setConfirming] = usePanelDraft<Confirming | null>(
    draftKey(LINK_ROWS[kind], "confirming"),
    null,
  );
  const [busy, send] = usePanelWork(draftKey(LINK_ROWS[kind], "busy"));
  // The control to focus once the render that shows it commits: a change's confirm button as it is
  // asked, the button that asked it once cancelled.
  const focusNext = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (focusNext.current === null) return;
    controlRef.current?.querySelector<HTMLElement>(focusNext.current)?.focus();
    focusNext.current = null;
  });
  const ask = (asked: Confirming) => {
    focusNext.current = `[data-link-id="${asked.linkId}"] [data-confirm]`;
    setConfirming(asked);
  };
  const cancel = () => {
    if (confirming !== null) {
      focusNext.current = `[data-link-id="${confirming.linkId}"] [data-asks="${confirming.change}"]`;
    }
    setConfirming(null);
  };
  const cancels = useCancelOnEscape(cancel);
  // A link turned off or replaced hands focus to the link now in its place, else the one before
  // it, else the row's first control (the give button).
  const controlRef = useRef<HTMLDivElement>(null);
  // The index of the link focus was last in; past every link while it was elsewhere (the give
  // button), so the link a give added takes it once the button leaves.
  const focusedItem = useRef(Number.POSITIVE_INFINITY);
  const keepsFocus = useFocusFallback(() => {
    const items = controlRef.current?.querySelectorAll<HTMLElement>("[data-link-item]") ?? [];
    const item = items[Math.min(focusedItem.current, items.length - 1)];
    return (item ?? controlRef.current)?.querySelector<HTMLElement>("button") ?? null;
  });
  const run = (change: () => Promise<boolean>) =>
    send(async () => {
      if (await change()) setConfirming(null);
    });

  if (state.phase === "loading") {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner />
        {t.loading}
      </p>
    );
  }
  if (state.phase === "failed") return <p className="text-sm text-muted-foreground">{t.failed}</p>;

  const confirm = (words: string, label: string, change: () => Promise<boolean>) => (
    <div className="flex flex-col gap-2 text-sm" role="group" {...cancels}>
      <p>{words}</p>
      {waitingLost > 0 && <p>{m.links.entries.lostWithLink(waitingLost)}</p>}
      <div className="flex gap-2">
        <Button
          variant="destructive"
          size="sm"
          data-confirm
          busy={busy}
          onClick={() => run(change)}
        >
          {label}
        </Button>
        <Button variant="ghost" size="sm" busy={busy} onClick={cancel}>
          {m.common.cancel}
        </Button>
      </div>
    </div>
  );

  /** The changes of `link` its creator may ask, or the one asked, said first. */
  const changesOf = ({ linkId }: ShownLink) => {
    if (confirming?.linkId === linkId) {
      return confirming.change === "giveAnew"
        ? confirm(t.giveAnewConfirm, t.giveAnew, () => onGiveAnew(linkId))
        : confirm(ofKind.turnOffConfirm, t.turnOff, () => onTurnOff(linkId));
    }
    return (
      <>
        <Button
          variant="ghost"
          size="sm"
          data-asks="giveAnew"
          onClick={() => ask({ linkId, change: "giveAnew" })}
        >
          {t.giveAnew}
        </Button>
        <Button
          variant="destructive-ghost"
          size="sm"
          data-asks="turnOff"
          onClick={() => ask({ linkId, change: "turnOff" })}
        >
          {t.turnOff}
        </Button>
      </>
    );
  };

  const { links } = state;
  return (
    <div
      ref={controlRef}
      className="flex flex-col gap-2"
      {...keepsFocus}
      onFocus={(e) => {
        keepsFocus.onFocus(e);
        const item = e.target.closest("[data-link-item]");
        const items = [...e.currentTarget.querySelectorAll("[data-link-item]")];
        focusedItem.current = item ? items.indexOf(item) : Number.POSITIVE_INFINITY;
      }}
    >
      <p className="text-xs text-muted-foreground">{ofKind.about(hostRunsLiveSync())}</p>
      {links.map((link, i) => {
        const asked = confirming?.linkId === link.linkId;
        return (
          <LinkItem
            key={link.linkId}
            linkId={link.linkId}
            label={ofKind.numbered(i + 1)}
            url={link.url}
          >
            {asked ? (
              changesOf(link)
            ) : (
              <div className="flex flex-wrap items-center gap-1">
                <CopyButton
                  label={t.copyShort}
                  value={link.url}
                  icon={CopyIcon}
                  variant="secondary"
                  size="sm"
                />
                {canManage && changesOf(link)}
              </div>
            )}
          </LinkItem>
        );
      })}
      {canManage && room && (
        <Button
          variant="secondary"
          size="sm"
          className="self-start"
          busy={busy}
          onClick={() => run(onGive)}
        >
          {busy ? <Spinner /> : <PlusIcon />}
          {ofKind.give}
        </Button>
      )}
      {canManage && maxLinks !== null && links.length > maxLinks && (
        <p className="text-sm text-muted-foreground">{ofKind.overFull(maxLinks)}</p>
      )}
      {canManage && maxLinks !== null && maxLinks > 1 && links.length === maxLinks && (
        <p className="text-sm text-muted-foreground">{ofKind.full(maxLinks)}</p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error(m)}
        </p>
      )}
    </div>
  );
}

/** The link `linkId` as a card: a group named `label`, the link itself, then its actions. */
function LinkItem({
  linkId,
  label,
  url,
  children,
}: {
  linkId: string;
  label: string;
  url: string;
  children: ReactNode;
}) {
  const labelId = useId();
  return (
    <div
      role="group"
      aria-labelledby={labelId}
      data-link-item
      data-link-id={linkId}
      className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3"
    >
      <span id={labelId} className="text-sm font-semibold">
        {label}
      </span>
      <span className="truncate font-mono text-xs text-muted-foreground">{url}</span>
      {children}
    </div>
  );
}

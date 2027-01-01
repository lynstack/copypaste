"use client";

import { AlertIcon } from "@lynstack/gom-react/icons/alert";
import { CheckIcon } from "@lynstack/gom-react/icons/check";
import { FileIcon } from "@lynstack/gom-react/icons/file";
import { LockIcon } from "@lynstack/gom-react/icons/lock";
import { useId, useRef, type ReactNode } from "react";
import { useSiteLimits } from "#/shared/api";
import { formatSize, useLocale, useMessages, type Messages } from "#/shared/i18n";
import { Button, OVERLAY_LAYER } from "#/shared/ui";
import { promptOf } from "./transfer-shown";
import { useCardFocus } from "./use-card-focus";
import type { TransferAction, TransferEntry } from "../../model/transfer/tab-transfers";

type Words = Messages["clip"]["transfer"];

/** A transfer's card over the page: in its corner, or along the bottom of a phone's screen. */
export const FLOATING_CARD = `fixed inset-x-0 bottom-0 ${OVERLAY_LAYER} flex flex-col gap-3 rounded-t-2xl border border-border bg-popover p-4 text-sm text-popover-foreground shadow-float sm:inset-x-auto sm:right-4 sm:bottom-4 sm:w-[24rem] sm:rounded-2xl outline-none`;

/**
 * What a transfer asks of the person (`promptOf`), floating over the page's corner, or along the
 * bottom of a phone's screen: focus moves to it as it opens, as it waits on the person.
 * `sameNetworkOnly`: the site has no STUN server, which is why two devices found no route.
 */
export function TransferPrompt({
  entry,
  peer,
  sameNetworkOnly,
  onAct,
}: {
  entry: TransferEntry;
  /** The other device's name. */
  peer: string;
  sameNetworkOnly: boolean;
  onAct: (action: TransferAction) => void;
}) {
  const t = useMessages().clip.transfer;
  const titleId = useId();
  const cardRef = useRef<HTMLDivElement>(null);
  const prompt = promptOf(entry);
  // The card itself takes focus, never an answer: a key the person was typing must answer nothing.
  // Again once this person confirmed a code: the answer they pressed leaves with it.
  const confirmed = entry.state.phase === "comparing" && entry.state.confirmed;
  useCardFocus(cardRef, `${entry.id} ${prompt} ${confirmed}`);
  if (prompt === null) return null;

  const body = {
    invite: () => <Invite t={t} entry={entry} peer={peer} onAct={onAct} titleId={titleId} />,
    compare: () => <Compare t={t} entry={entry} peer={peer} onAct={onAct} titleId={titleId} />,
    mismatch: () => (
      <Ended titleId={titleId} title={t.mismatchTitle} body={t.mismatchBody} t={t} onAct={onAct} />
    ),
    noRoute: () => (
      <NoRoute
        t={t}
        entry={entry}
        sameNetworkOnly={sameNetworkOnly}
        onAct={onAct}
        titleId={titleId}
      />
    ),
    unsupported: () => (
      <Ended
        titleId={titleId}
        title={t.unsupportedTitle}
        body={t.unsupportedBody}
        t={t}
        onAct={onAct}
      />
    ),
  }[prompt];

  return (
    <div
      ref={cardRef}
      role="dialog"
      aria-labelledby={titleId}
      tabIndex={-1}
      className={FLOATING_CARD}
    >
      {body()}
    </div>
  );
}

type StepProps = {
  t: Words;
  entry: TransferEntry;
  peer: string;
  titleId: string;
  onAct: (action: TransferAction) => void;
};

function Title({ id, icon, children }: { id: string; icon: ReactNode; children: ReactNode }) {
  return (
    <h2 id={id} className="flex items-center gap-2 font-semibold [&_svg]:size-4">
      {icon}
      {children}
    </h2>
  );
}

function Actions({ children }: { children: ReactNode }) {
  return <div className="flex justify-end gap-2">{children}</div>;
}

function Invite({ t, entry, peer, titleId, onAct }: StepProps) {
  const { locale } = useLocale();
  return (
    <>
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary [&_svg]:size-4">
          <FileIcon />
        </span>
        <div className="min-w-0">
          <h2 id={titleId} className="font-semibold">
            {t.inviteTitle}
          </h2>
          <p className="truncate text-muted-foreground">
            {entry.file.name} · {formatSize(entry.file.size, locale)}
          </p>
        </div>
      </div>
      <p>
        {t.from} <span className="font-medium">{peer}</span>
      </p>
      <Actions>
        <Button variant="ghost" onClick={() => onAct({ do: "decline" })}>
          {t.decline}
        </Button>
        <Button onClick={() => onAct({ do: "accept" })}>{t.accept}</Button>
      </Actions>
    </>
  );
}

/** A six-digit code as both screens show it: two groups of three, for reading aloud. */
const spaced = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

function Compare({ t, entry, peer, titleId, onAct }: StepProps) {
  const { state } = entry;
  if (state.phase !== "comparing") return null;
  const picking = state.options !== null && !state.confirmed;
  return (
    <>
      <Title id={titleId} icon={<LockIcon />}>
        {t.compareTitle}
      </Title>
      <p className="text-muted-foreground">
        {t.otherDevice} <span className="font-medium text-foreground">{peer}</span>
      </p>
      {picking ? (
        <>
          <p>{t.whichCode}</p>
          <div className="flex flex-col gap-2">
            {state.options?.map((code) => (
              <Button
                key={code}
                variant="outline"
                size="lg"
                className="font-mono text-lg tracking-widest tabular-nums"
                onClick={() => onAct({ do: "choose", code })}
              >
                {spaced(code)}
              </Button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{t.pickHint}</p>
          <Actions>
            <Button variant="ghost" onClick={() => onAct({ do: "mismatch" })}>
              {t.noneMatch}
            </Button>
          </Actions>
        </>
      ) : (
        <>
          <p className="self-center rounded-xl bg-muted px-5 py-2 font-mono text-3xl font-semibold tracking-widest tabular-nums">
            {spaced(state.code)}
          </p>
          <p className="text-xs text-muted-foreground">{t.codeHint}</p>
          {state.confirmed && (
            <p className="flex items-center gap-1.5 rounded-md bg-primary/10 px-2 py-1.5 text-xs text-primary [&_svg]:size-3.5">
              <CheckIcon />
              {t.youConfirmed}
            </p>
          )}
          {!state.confirmed && state.peerConfirmed && (
            <p className="flex items-center gap-1.5 rounded-md bg-success px-2 py-1.5 text-xs text-success-foreground [&_svg]:size-3.5">
              <CheckIcon />
              {t.senderPicked}
            </p>
          )}
          {!state.confirmed && (
            <Actions>
              <Button variant="ghost" onClick={() => onAct({ do: "mismatch" })}>
                {t.different}
              </Button>
              <Button onClick={() => onAct({ do: "confirm" })}>{t.same}</Button>
            </Actions>
          )}
        </>
      )}
    </>
  );
}

function Ended({
  t,
  titleId,
  title,
  body,
  onAct,
  retry = false,
}: {
  t: Words;
  titleId: string;
  title: string;
  body: string;
  onAct: (action: TransferAction) => void;
  /** The sender may send the file to the same device again. */
  retry?: boolean;
}) {
  return (
    <>
      <Title id={titleId} icon={<AlertIcon />}>
        <span className="text-destructive">{title}</span>
      </Title>
      <p>{body}</p>
      <Actions>
        <Button variant={retry ? "ghost" : "secondary"} onClick={() => onAct({ do: "dismiss" })}>
          {t.close}
        </Button>
        {retry && <Button onClick={() => onAct({ do: "retry" })}>{t.retry}</Button>}
      </Actions>
    </>
  );
}

function NoRoute({
  t,
  entry,
  titleId,
  sameNetworkOnly,
  onAct,
}: Omit<StepProps, "peer"> & { sameNetworkOnly: boolean }) {
  const { locale } = useLocale();
  const limits = useSiteLimits();
  const maxFile = limits ? formatSize(limits.maxFileBytes, locale) : "";
  return (
    <Ended
      t={t}
      titleId={titleId}
      title={sameNetworkOnly ? t.sameNetworkTitle : t.noRouteTitle}
      body={sameNetworkOnly ? t.sameNetworkBody : t.noRouteBody(maxFile)}
      onAct={onAct}
      retry={entry.role === "sending"}
    />
  );
}

"use client";

import { AlertIcon } from "@lynstack/gom-react/icons/alert";
import { CheckIcon } from "@lynstack/gom-react/icons/check";
import { CopyIcon } from "@lynstack/gom-react/icons/copy";
import { InboxIcon } from "@lynstack/gom-react/icons/inbox";
import { UnlinkIcon } from "@lynstack/gom-react/icons/unlink";
import { useEffect, useId, useRef } from "react";
import type { HeldLink } from "#/entities/clip";
import { MAX_ENTRY_BYTES, pagePath, pageTitle } from "#/shared/config";
import { type Messages, useMessages } from "#/shared/i18n";
import { guardLeaving } from "#/shared/lib";
import { Link } from "#/shared/navigation";
import {
  Badge,
  Button,
  buttonVariants,
  cardRecipe,
  CopyButton,
  fieldText,
  Spinner,
  StatusScreen,
} from "#/shared/ui";
import { ClipSkeleton } from "./clip-skeleton";
import { useUnsentText } from "../model/sender/unsent-text";
import { type SenderState, useSender } from "../model/sender/use-sender";

const bytesOf = (text: string) => new TextEncoder().encode(text).length;

type EndedWords = { title: string; heading: string; body: string };

/** The words of each state of the link that shows no field: why nothing is sent by it. */
const ENDED_WORDS: Record<
  Exclude<SenderState["link"], "checking" | "open">,
  (m: Messages) => EndedWords
> = {
  gone: (m) => m.links.view.gone,
  failed: (m) => m.links.view.failed,
  unknownKey: (m) => m.links.send.unknownKey,
};

/**
 * What a write-only link's holder sees: a field to type or paste text into and Send, what this
 * tab sent, and why an entry wasn't sent, with the text kept in the field until it is. Nothing of
 * the clip it sends into. A link that leads to no clip says so, and one nothing can be sent by
 * (`unknownKey`) says so as it opens, each with the unsent text to copy. The text is the tab's
 * until it is sent (`useUnsentText`).
 */
export function SenderView({ secret, encrypted }: HeldLink) {
  const m = useMessages();
  const t = m.links.send;
  const { state, send, retry } = useSender(secret, encrypted);
  const [text, setText] = useUnsentText({ secret, encrypted });
  const fieldId = useId();
  const hintId = useId();
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  // Typed text is this tab's alone until it is sent.
  const unsent = text.trim() !== "";
  useEffect(() => (unsent ? guardLeaving(() => true) : undefined), [unsent]);

  if (state.link === "checking") return <ClipSkeleton />;
  if (state.link !== "open") {
    const { link } = state;
    const words = ENDED_WORDS[link](m);
    return (
      <>
        <title>{pageTitle(words.title)}</title>
        <StatusScreen
          icon={link === "failed" ? <AlertIcon /> : <UnlinkIcon />}
          title={words.heading}
          description={link === "gone" && unsent ? t.goneUnsent : words.body}
          actions={
            <>
              {link !== "failed" && unsent && (
                <CopyButton label={t.copyUnsent} value={text} icon={CopyIcon} />
              )}
              {link === "failed" ? (
                <Button onClick={retry}>{m.links.view.failed.retry}</Button>
              ) : (
                <Link href={pagePath("/")} className={buttonVariants({ variant: "secondary" })}>
                  {m.common.createClip}
                </Link>
              )}
            </>
          }
        />
      </>
    );
  }

  const busy = state.sending.phase === "sending";
  const tooLong = bytesOf(text) > MAX_ENTRY_BYTES;
  const empty = text.trim() === "";
  const submit = async () => {
    if (busy || tooLong || empty) return;
    if (await send(text)) {
      setText("");
      fieldRef.current?.focus();
    }
  };
  const status =
    state.sending.phase === "sending"
      ? state.sending.retrying
        ? t.retrying
        : t.sending
      : state.sending.phase === "notSent"
        ? t.notSent[state.sending.why]
        : "";

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4">
      <title>{pageTitle(t.title)}</title>
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">{t.title}</h1>
        <Badge>
          <InboxIcon className="size-3.5" />
          {t.sendOnly}
        </Badge>
      </header>
      <p className="text-sm text-muted-foreground">{t.about}</p>
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label htmlFor={fieldId} className="text-sm font-semibold">
          {t.label}
        </label>
        <textarea
          ref={fieldRef}
          id={fieldId}
          value={text}
          rows={8}
          readOnly={busy}
          aria-describedby={hintId}
          aria-invalid={tooLong}
          onChange={(e) => setText(e.target.value)}
          className={`w-full rounded-lg border border-input bg-card p-3 text-foreground outline-none focus:border-ring ${fieldText}`}
        />
        <p id={hintId} className="text-sm text-muted-foreground">
          {tooLong ? t.tooLong : t.hint}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" aria-disabled={busy || tooLong || empty}>
            {busy ? <Spinner /> : <InboxIcon />}
            {t.send}
          </Button>
          <p
            role="status"
            className={
              state.sending.phase === "notSent"
                ? "text-sm text-destructive"
                : "text-sm text-muted-foreground"
            }
          >
            {status}
          </p>
        </div>
      </form>
      {state.sent.length > 0 && (
        <section aria-label={t.sentList} className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">{t.sentList}</h2>
          <ol className="flex flex-col gap-2">
            {state.sent.map((entry) => (
              <li
                key={entry.id}
                className={cardRecipe({
                  padding: "sm",
                  className: "flex items-start gap-2 text-sm",
                })}
              >
                <span className="mt-0.5 text-muted-foreground">
                  <CheckIcon />
                </span>
                <span className="min-w-0 break-words whitespace-pre-wrap">{entry.text}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </main>
  );
}

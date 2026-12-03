"use client";

import { useEffect, useState } from "react";
import { entryKeys, EntryKeyUnknown, linkKeys, type HeldLink } from "#/entities/clip";
import { api, ApiError, sendUntilAnswered } from "#/shared/api";

/** Why the last entry wasn't sent: the clip holds as much as it may, or it couldn't be sent. */
type NotSent =
  /** The clip's queue is full until a device holding its name opens it. */
  | "full"
  /**
   * The entry public key handed over isn't the one the link was given for, or the clip isn't
   * encrypted as the link says: nothing was sealed or sent.
   */
  | "unknownKey"
  /** Any other failure: the server's refusal, or a response this page can't read. */
  | "failed";

/**
 * What a write-only link's holder sees of its link (`link`: being checked, open to send by, gone
 * for good, unreachable, or "unknownKey": what the site handed over for it isn't what the link was
 * given for, so nothing can be sent by it), of the entry it is sending (`sending`: none, one on
 * its way and whether it waits to be sent again, or why the last wasn't sent), and what this tab
 * sent (`sent`, oldest first, held in memory alone).
 */
export type SenderState = {
  link: "checking" | "open" | "gone" | "failed" | "unknownKey";
  sending:
    | { phase: "idle" }
    | { phase: "sending"; retrying: boolean }
    | { phase: "notSent"; why: NotSent };
  sent: readonly { id: number; text: string }[];
};

/** Whether `err` says the link, as its holder may know it, leads to no clip. */
const leadsNowhere = (err: unknown) => err instanceof ApiError && err.clipGone;

const refusedAs = (err: unknown, code: string) => err instanceof ApiError && err.code === code;

/** The link `secret` makes, as its holder names it to the API. */
const senderLinkOf = (secret: string) => linkKeys.holderLinkOf("write", secret);

/**
 * Sends `text` by the write-only link `held`: asks how to seal for the clip as it is now, seals it
 * (`sealerOf`, which seals to no key the link's giver never named, and sends nothing as written
 * into a clip its link says is encrypted), and sends it until
 * the server answers for good, once under one `Idempotency-Key`. A clip given a new key between
 * the two is asked again, once.
 */
async function sendBy(held: HeldLink, text: string, retrying: (waiting: boolean) => void) {
  const link = await senderLinkOf(held.secret);
  for (let attempt = 0; ; attempt++) {
    const { inbox } = await api.byLink.inbox(link);
    const body = await (await entryKeys.sealerOf(held, inbox))(text);
    try {
      await sendUntilAnswered(
        (idempotencyKey) => api.byLink.sendEntry(link, body, { idempotencyKey }),
        { retrying },
      );
      return;
    } catch (err) {
      if (attempt > 0 || !refusedAs(err, "encryption")) throw err;
    }
  }
}

/**
 * The write-only link `secret`, which says whether its clip is `encrypted`, as its holder uses it:
 * checked as the page opens, against the clip it leads to as `send` checks it (`sealerOf`), so a
 * link nothing can be sent by says so before anything is typed; then `send` sends one entry at a
 * time and resolves whether it was sent. The holder reads nothing of the clip, and joins no
 * channel. `retry` checks the link again after it couldn't be reached.
 */
export function useSender(secret: string, encrypted: boolean) {
  const [state, setState] = useState<SenderState>({
    link: "checking",
    sending: { phase: "idle" },
    sent: [],
  });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    const show = (link: SenderState["link"]) => current && setState((was) => ({ ...was, link }));
    senderLinkOf(secret)
      .then((link) => api.byLink.inbox(link))
      .then(({ inbox }) => entryKeys.sealerOf({ secret, encrypted }, inbox))
      .then(
        () => show("open"),
        (err: unknown) => {
          if (err instanceof EntryKeyUnknown) show("unknownKey");
          else show(leadsNowhere(err) ? "gone" : "failed");
        },
      );
    return () => {
      current = false;
    };
  }, [secret, encrypted, attempt]);

  const send = async (text: string): Promise<boolean> => {
    const sending = (retrying: boolean) =>
      setState((was) => ({ ...was, sending: { phase: "sending", retrying } }));
    sending(false);
    try {
      await sendBy({ secret, encrypted }, text, sending);
      setState((was) => ({
        ...was,
        sending: { phase: "idle" },
        sent: [...was.sent, { id: was.sent.length, text }],
      }));
      return true;
    } catch (err) {
      if (leadsNowhere(err)) {
        setState((was) => ({ ...was, link: "gone", sending: { phase: "idle" } }));
        return false;
      }
      const why: NotSent =
        err instanceof EntryKeyUnknown
          ? "unknownKey"
          : refusedAs(err, "entriesFull")
            ? "full"
            : "failed";
      setState((was) => ({ ...was, sending: { phase: "notSent", why } }));
      return false;
    }
  };

  const retry = () => {
    setState((was) => ({ ...was, link: "checking" }));
    setAttempt((n) => n + 1);
  };

  return { state, send, retry };
}

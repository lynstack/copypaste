"use client";

import {
  Outbox,
  type ClipMeta,
  type ClipPayload,
  type IdempotencyKey,
  type Resending,
} from "#/shared/api";
import { burnedFilesUntil } from "#/shared/config";
import { type HeldKey, tabKeys, type TabKeys } from "#/shared/crypto";
import type { Message } from "#/shared/i18n";
import { guardLeaving, serverNow } from "#/shared/lib";
import { TabBurn } from "./tab-burn";
import { TabSetting } from "./tab-setting";
import type { TabWrite } from "./tab-write";
import { type Rescued, joinWords } from "../text/rescued";
import { browserDevices } from "../transfer/browser-devices";
import { TabTransfers } from "../transfer/tab-transfers";

/**
 * The encryption a session in this tab gave the clip made at `createdAt` (null: not created
 * yet): its key as the session held it, and the clip's version once the change committed.
 */
export type CommittedEncryption = {
  held: HeldKey;
  createdAt: string | null;
  version: number;
};

/** A key a session in this tab encrypted the clip under, and the encryption it gave it. */
export type TabEncryption = { key: CryptoKey; committed: CommittedEncryption };

/**
 * A burn-after-read clip a session in this tab revealed, and so burned: `clip` from the server's
 * response, the key that opened it (null: none known yet, or an unencrypted clip) and when it
 * burned (epoch ms, server clock).
 */
export type RevealedInTab = { clip: ClipPayload; key: HeldKey | null; burnedAt: number };

/** A session on the clip, as the tab's other sessions reach it. */
type ClipTabMember = {
  /** A session in this tab turned encryption on, or re-keyed it, under `key`; it committed. */
  encryptedHere(key: CryptoKey, committed: CommittedEncryption): void;
  /**
   * What `turningEncryptionOn`, `lastEncryption`, `outbox` or `burn` says may have changed.
   */
  changed(): void;
  /** The server responded to a session's change of a setting with `clip`, as it made it. */
  settingAnswered?(clip: ClipMeta): void;
  /** A write of the tab's (`TabWrite`) ended without doing what was asked, for `why`. */
  writeFailed?(why: Message): void;
  /** A session in this tab did something the person should hear of, said as `news`. */
  told?(news: Message): void;
  /** A session in this tab revealed and burned the clip, as `revealed`. */
  revealed?(revealed: RevealedInTab): void;
};

/**
 * What the sessions on one clip in this tab share, beside the key the tab holds (`tabKeys`): a
 * page Next.js keeps while showing the clip again under another path holds text too.
 */
export class ClipInTab {
  // Changes turning encryption on, from when each is asked for until the server responds.
  private encrypting = 0;
  private readonly members = new Set<ClipTabMember>();
  // Text closed editors rescued, held in memory, like the tab's keys, for the next editor.
  private handedOver: Rescued | null = null;
  private readonly claimants = new Set<(words: Rescued) => void>();
  private releaseGuard: (() => void) | null = null;
  private last: TabEncryption | null = null;
  private revealedHere: RevealedInTab | null = null;
  // The clip a reveal in this tab burned, from its response, before the page that sent it shows it.
  private burnedByReveal: string | null = null;
  // News for the page that next shows the clip made at `createdAt` (`holdNewsFor`).
  private held: { createdAt: string; news: Message[] } | null = null;

  /**
   * The writes the sessions send for the clip but its text (`TabWrite`), each in the lane of its
   * kind: every session sees each until the server responds to it, and a write that may still
   * commit holds back what depends on it.
   */
  readonly outbox = new Outbox<TabWrite>();

  /**
   * The burn-after-read changes the sessions send, and the setting chosen for a clip the tab has
   * yet to create, which they all show.
   */
  readonly burn = new TabBurn(
    this.outbox,
    (clip) => this.tell((m) => m.settingAnswered?.(clip)),
    () => this.tell((m) => m.changed()),
    (why) => this.writeFailed(why),
  );

  /**
   * The files sent straight between this tab and another device on the clip, which every page
   * shows, and which go on through a language switch.
   */
  readonly transfers: TabTransfers;

  /** The expiry changes the sessions send, and the newest version in their responses. */
  readonly expiry = new TabSetting(
    this.outbox,
    "expiry",
    (clip) => clip.expiryVersion,
    (clip) => this.tell((m) => m.settingAnswered?.(clip)),
  );

  constructor(
    private readonly slug: string,
    private readonly keys: TabKeys,
  ) {
    this.transfers = new TabTransfers(slug, browserDevices);
    this.outbox.subscribe(() => this.tell((m) => m.changed()));
    // Lives as long as the tab's keys: one per clip name, for the tab's life.
    keys.watch(slug, () => {
      if (!this.last || keys.held(slug)?.key === this.last.key) return;
      this.last = null;
      this.tell((m) => m.changed());
    });
  }

  /**
   * Whether a session in this tab is turning encryption on, from when it is asked for until the
   * server responds: no text may leave any session as plaintext.
   */
  get turningEncryptionOn() {
    return this.encrypting > 0;
  }

  /**
   * Whether a change of encryption to a new key (turning it on, or re-keying) is being retried:
   * a request of it was retried, its response lost or the server turning it away for now.
   */
  get newKeyRetried(): boolean {
    return this.outbox.pending.some(
      (entry) => entry.tag.kind === "encryption" && entry.tag.toNewKey && entry.retried,
    );
  }

  /** The kind of the tab's oldest write that can't reach the server yet; null when none. */
  get stuckWrite(): TabWrite["kind"] | null {
    return this.outbox.pending.find((entry) => entry.retrying)?.tag.kind ?? null;
  }

  /**
   * A write of the tab's ended without doing what was asked, for `why`: every session says so, as
   * the one that sent it may be hidden by now (a language switch).
   */
  writeFailed(why: Message) {
    this.tell((m) => m.writeFailed?.(why));
  }

  /** Sends the write `tag` describes in the lane of its kind (`Outbox.send`). */
  send<T>(
    tag: TabWrite,
    build: () => (idempotencyKey: IdempotencyKey) => Promise<T>,
    options?: Pick<Resending, "forMs">,
  ): Promise<T> {
    return this.outbox.send(tag.kind, tag, build, options);
  }

  /**
   * Holds the clip a session in this tab revealed and burned, as `revealed`, and tells every
   * session, which shows it; a page opened later finding the name empty, as after a language
   * switch, shows it too, for as long as the clip's files can still be fetched.
   */
  shareRevealed(revealed: RevealedInTab) {
    this.revealedHere = revealed;
    this.tell((m) => m.revealed?.(revealed));
  }

  /** Notes that a reveal in this tab burned the clip made at `createdAt`, on its response. */
  noteRevealBurned(createdAt: string) {
    this.burnedByReveal = createdAt;
  }

  /**
   * Forgets the clip a session in this tab last revealed, and its key, once its files no longer
   * download (`burnedFilesUntil`); returns it while it is fresh, for a page opened since, else
   * null.
   */
  forgetRevealedIfStale(): RevealedInTab | null {
    const shown = this.revealedHere;
    if (shown && serverNow() >= burnedFilesUntil(shown.burnedAt)) this.revealedHere = null;
    return this.revealedHere;
  }

  /** Whether a reveal a session in this tab sent burned the clip made at `createdAt`. */
  burnedHere(createdAt: string): boolean {
    return this.burnedByReveal === createdAt;
  }

  /**
   * Hands the rescued text `words` to the newest editor open on the clip, or holds it (after any
   * held before) until one opens.
   */
  handOverWords(words: Rescued) {
    const newest = [...this.claimants].at(-1);
    if (newest) return newest(words);
    this.handedOver = joinWords(this.handedOver, words);
    this.releaseGuard ??= guardLeaving(() => this.handedOver !== null);
  }

  /** The rescued text handed over that no editor has claimed yet; null if none. */
  get waitingWords(): Rescued | null {
    return this.handedOver;
  }

  /**
   * Calls `onWords` with the rescued text handed over now, and with text rescued later while it
   * is the newest claimant, until the returned cleanup.
   */
  claimWords(onWords: (words: Rescued) => void): () => void {
    this.claimants.add(onWords);
    const waiting = this.handedOver;
    if (waiting) {
      this.handedOver = null;
      this.releaseGuard?.();
      this.releaseGuard = null;
      onWords(waiting);
    }
    return () => void this.claimants.delete(onWords);
  }

  /** Tells `member` what the others do, until the returned cleanup. */
  join(member: ClipTabMember): () => void {
    this.members.add(member);
    return () => void this.members.delete(member);
  }

  /** Runs `work`, which turns encryption on, telling every member when it begins and ends. */
  async whileEncrypting<T>(work: () => Promise<T>): Promise<T> {
    this.encrypting++;
    this.tell((m) => m.changed());
    try {
      return await work();
    } finally {
      this.encrypting--;
      this.tell((m) => m.changed());
    }
  }

  /** A session's own encryption of the clip committed under `key`, which the tab then holds. */
  encryptedHere(key: CryptoKey, committed: CommittedEncryption) {
    this.last = { key, committed };
    if (this.keys.held(this.slug)?.key !== key) {
      const { held, createdAt } = committed;
      this.keys.hold(this.slug, { ...held, createdAt, keptAt: Date.now() });
    }
    this.tell((m) => m.encryptedHere(key, committed));
  }

  /**
   * A session did something the person should hear of (`news`): every session says so, as the
   * one that did it may be hidden by now (a language switch, its last save run as it closed).
   * With none on the clip, the person has left it, and no one is told.
   */
  say(news: Message) {
    this.tell((m) => m.told?.(news));
  }

  /**
   * Holds `news` for the page that next shows the clip made at `createdAt`, which takes it
   * (`takeNewsFor`): the tab made the clip, and the page that opens it next says what it did.
   */
  holdNewsFor(createdAt: string, news: Message) {
    const kept = this.held?.createdAt === createdAt ? this.held.news : [];
    this.held = { createdAt, news: [...kept, news] };
  }

  /**
   * The news held for the clip made at `createdAt`, which only the page showing it asks for;
   * the tab holds none after, for it or for any other clip.
   */
  takeNewsFor(createdAt: string): Message[] {
    const news = this.held?.createdAt === createdAt ? this.held.news : [];
    this.held = null;
    return news;
  }

  /**
   * The encryption a session in this tab last gave the clip, while the tab still holds its key;
   * null once it forgot it (the clip ended, a load found it opens nothing, encryption turned off
   * or re-keyed elsewhere), or if none did.
   */
  get lastEncryption(): TabEncryption | null {
    return this.last;
  }

  private tell(news: (member: ClipTabMember) => void) {
    for (const member of [...this.members]) news(member);
  }
}

// One set per tab, as the keys it holds are.
const tabs = new WeakMap<TabKeys, Map<string, ClipInTab>>();

/** The clip `slug` as the sessions on it in this tab share it. */
export function clipInTab(slug: string): ClipInTab {
  const tab = tabKeys();
  const clips = tabs.get(tab) ?? new Map<string, ClipInTab>();
  tabs.set(tab, clips);
  const clip = clips.get(slug) ?? new ClipInTab(slug, tab);
  clips.set(slug, clip);
  return clip;
}

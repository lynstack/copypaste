"use client";

import type { ClipMeta, Outbox } from "#/shared/api";
import type { Message } from "#/shared/i18n";
import { TabSetting } from "./tab-setting";
import type { BurnChange, TabWrite } from "./tab-write";
import { createdBefore, seenNoEarlier } from "../../lib/clip-order";

/**
 * A clip as a load or a response found it: its setting and whether this device owns it unread
 * when sealed for a reader.
 */
export type BurnFound = {
  createdAt: string;
  burnVersion?: number;
  burnAfterRead?: boolean;
  isOwner?: boolean;
};

const BURN_NOT_ON: Message = (m) => m.clip.notice.burnNotOn;

/** The newest burn-after-read setting the server told any session in this tab. */
type BurnKnown = { createdAt: string; burnVersion: number; burnAfterRead: boolean };

/** The later of two clips by when each was made, or the one given; null when neither is. */
function newestOf(a: string | null, b: string | null): string | null {
  if (a === null || b === null) return a ?? b;
  return createdBefore(a, b) ? b : a;
}

/**
 * What the sessions of one clip in a tab know of its burn-after-read: the setting chosen for a
 * clip the tab has yet to create (`forNewClip`), the changes the tab's outbox holds (each shown,
 * and kept text off the channel for, until the server responds to it), the newest setting the
 * server told any session (`known`, which keeps text off the channel while it burns) and the
 * newest version in the responses to the tab's own changes (`TabSetting`), which a change goes
 * over. A session's own clip may not show either yet. `ClipInTab` owns one and tells its members.
 */
export class TabBurn {
  private known: BurnKnown | null = null;
  // Chosen for the clip the tab has yet to create; null when none is, or once settled.
  private chosenForNewClip: boolean | null = null;
  // A session in this tab sent a create since a clip found under the name last settled the choice.
  private createSent = false;
  // Each clip a session in this tab found, sealed ones too, by when it was made: when it was first
  // found (epoch ms, this device's clock).
  private readonly found = new Map<string, number>();
  // The newest clip known gone where the choice was made: it is for a clip made after it.
  private choiceAfter: string | null = null;
  // How many changes the tab's sessions chose, the newest last.
  private chosen = 0;
  private readonly setting: TabSetting<"burn">;

  constructor(
    outbox: Outbox<TabWrite>,
    /** Tells every session in this tab a response, `clip` as the server made it. */
    tellAnswered: (clip: ClipMeta) => void,
    /** Tells every session in this tab that `forNewClip` changed. */
    private readonly tellChanged: () => void,
    /** Tells every session in this tab that what it chose wasn't done, for `why`. */
    private readonly tellNotDone: (why: Message) => void,
  ) {
    this.setting = new TabSetting(outbox, "burn", (clip) => clip.burnVersion, tellAnswered);
  }

  /** The tab's changes of the setting the outbox holds, oldest first. */
  private get changes() {
    return this.setting.changes;
  }

  /**
   * Burn-after-read chosen for the clip the tab has yet to create under the name, which its
   * create carries; false when none was, or once a clip found under the name settled it
   * (`settle`).
   */
  get forNewClip(): boolean {
    return this.chosenForNewClip ?? false;
  }

  /**
   * Chooses burn-after-read `value` for the clip the tab has yet to create, which all pages show,
   * on a page that found the name free after the clip made at `goneAfter` (`newestFoundBy`; null:
   * none): the choice is for a clip made after it, and after any another page chose it over.
   */
  chooseForNewClip(value: boolean, goneAfter: string | null) {
    const after = this.chosenForNewClip === null ? null : this.choiceAfter;
    this.choiceAfter = newestOf(after, goneAfter);
    this.setForNewClip(value);
  }

  /**
   * The newest clip a session in this tab had found by `at` (epoch ms, this device's clock), by
   * when it was made; null when none. A load asked for at `at` that finds the name free knows it
   * gone.
   */
  newestFoundBy(at: number): string | null {
    let newest: string | null = null;
    for (const [createdAt, foundAt] of this.found) {
      if (foundAt <= at) newest = newestOf(newest, createdAt);
    }
    return newest;
  }

  private setForNewClip(value: boolean | null) {
    if (value === this.chosenForNewClip) return;
    this.chosenForNewClip = value;
    this.tellChanged();
  }

  /** Notes that a session in this tab sends a create, which carries `forNewClip`. */
  noteCreateSent() {
    this.createSent = true;
  }

  /**
   * A session in this tab took the clip `c`, by any response or load (`ClipState.onClipTaken`),
   * or found it sealed: notes it found, keeps its setting if newer than the newest known, and
   * settles the choice for a new clip by it, unless `c` was made no later than the clip the
   * choosing page knew gone, as a late response about a clip deleted since is: the choice is for a
   * clip made after. The tab's own clip (one this device owns, found since the tab sent a create,
   * its response arriving or lost) should have what the tab chose last, which may be newer than
   * what the create carried: returns that setting when the clip lacks it, for the caller to send
   * as a change. Device-wide, as ownership is: a clip another tab of this browser made counts too.
   * Of a clip made elsewhere, every session says when the tab chose burn-after-read and the clip
   * hasn't it (a clip sealed for a reader has). Null when nothing is to be sent.
   */
  settle(c: BurnFound): boolean | null {
    const after = this.choiceAfter;
    if (!this.found.has(c.createdAt)) this.found.set(c.createdAt, Date.now());
    this.keep(c);
    const chosen = this.chosenForNewClip;
    const madeBeforeTheChoice =
      chosen !== null && after !== null && !createdBefore(after, c.createdAt);
    if (madeBeforeTheChoice) return null;
    const tabsOwn = this.createSent && c.isOwner === true;
    this.createSent = false;
    this.setForNewClip(null);
    if (chosen === null) return null;
    if (tabsOwn) return chosen === c.burnAfterRead ? null : chosen;
    if (chosen && c.burnAfterRead === false) this.tellNotDone(BURN_NOT_ON);
    return null;
  }

  /** Counts a change a session in this tab chose, the newest from now; returns its turn. */
  takeTurn(): number {
    return ++this.chosen;
  }

  /** Whether the change chosen at `turn` is the newest any session in this tab chose. */
  isLatest(turn: number): boolean {
    return turn === this.chosen;
  }

  /** The newest change, which the tab shows over its clip until its response; null: none. */
  get newest(): BurnChange | null {
    return this.setting.newest;
  }

  /**
   * Whether the clip made at `createdAt` is, or may be made, burn-after-read: the newest setting
   * the server told the tab is, or a change of the tab's with no response yet turns it on.
   */
  isOrMayBecomeBurn(createdAt: string): boolean {
    if (this.known?.createdAt === createdAt && this.known.burnAfterRead) return true;
    return this.changes.some((u) => u.value && u.createdAt === createdAt);
  }

  /**
   * The newest setting version a response to one of the tab's changes brought, for the clip made
   * at `createdAt`; null if none did. A session's own clip may not show it yet.
   */
  answeredVersion(createdAt: string): number | null {
    return this.setting.answeredVersion(createdAt);
  }

  /** The server responded to a change with the clip as it made it: every session takes it. */
  answered(clip: ClipMeta) {
    this.keep(clip);
    this.setting.answered(clip);
  }

  /** Keeps `c`'s setting if it is newer than the newest known: a later clip, or a later version. */
  private keep(c: BurnFound) {
    const { createdAt, burnVersion, burnAfterRead } = c;
    if (burnVersion === undefined || burnAfterRead === undefined) return;
    const seen = this.known && { createdAt: this.known.createdAt, version: this.known.burnVersion };
    if (seenNoEarlier(seen, createdAt, burnVersion)) {
      this.known = { createdAt, burnVersion, burnAfterRead };
    }
  }
}

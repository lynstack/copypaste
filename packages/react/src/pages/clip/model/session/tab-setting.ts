"use client";

import type { ClipMeta, Outbox } from "#/shared/api";
import type { TabWrite } from "./tab-write";
import { seenNoEarlier } from "../../lib/clip-order";

/** The kinds of `TabWrite` that change one of the clip's settings, each over its own version. */
type SettingKind = Extract<TabWrite["kind"], "burn" | "expiry">;

/** A change of the setting `K`, as the tab's outbox holds it. */
type SettingChange<K extends SettingKind> = Extract<TabWrite, { kind: K }>;

/**
 * What the sessions of one clip in a tab share of one setting's changes: those the tab's outbox
 * holds, until the server answers each, and the newest version an answer to them brought, which
 * the next change goes over. Never a load's version, which may hold another device's change to
 * be told of. `ClipInTab` owns one per setting.
 */
export class TabSetting<K extends SettingKind> {
  private answeredAt: { createdAt: string; version: number } | null = null;

  constructor(
    private readonly outbox: Outbox<TabWrite>,
    private readonly kind: K,
    /** The setting's own version in a clip the server answered with. */
    private readonly versionOf: (clip: ClipMeta) => number,
    /** Tells every session of the tab an answer, `clip` as the server made it. */
    private readonly tellAnswered: (clip: ClipMeta) => void,
  ) {}

  /** The tab's changes of the setting the outbox holds, oldest first. */
  get changes(): SettingChange<K>[] {
    const ofKind = (tag: TabWrite): tag is SettingChange<K> => tag.kind === this.kind;
    return this.outbox.pending.flatMap((entry) => (ofKind(entry.tag) ? [entry.tag] : []));
  }

  /** The newest change of the setting the outbox holds, which the tab shows; null while none is. */
  get newest(): SettingChange<K> | null {
    return this.changes.at(-1) ?? null;
  }

  /**
   * The newest version an answer to one of the tab's changes brought, for the clip made at
   * `createdAt`; null if none did. A session's own clip may not show it yet.
   */
  answeredVersion(createdAt: string): number | null {
    return this.answeredAt?.createdAt === createdAt ? this.answeredAt.version : null;
  }

  /** The server answered a change with `clip`: keeps its version if newest, tells every session. */
  answered(clip: ClipMeta) {
    const { createdAt } = clip;
    const version = this.versionOf(clip);
    if (seenNoEarlier(this.answeredAt, createdAt, version)) {
      this.answeredAt = { createdAt, version };
    }
    this.tellAnswered(clip);
  }
}

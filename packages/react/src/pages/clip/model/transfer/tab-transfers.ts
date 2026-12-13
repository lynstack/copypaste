"use client";

import type { DirectFileInfo, DirectSignal } from "@copypaste/protocol/api";
import {
  describedFile,
  describeFile,
  receiveDirect,
  sendDirect,
  type FileSaving,
  type PeerFactory,
  type ReceivingTransfer,
  type SendingTransfer,
  type SignalLink,
  type TransferState,
} from "#/shared/direct-transfer";
import { guardLeaving } from "#/shared/lib";
import { TabHistory, type HistoryStore } from "./tab-history";
import type { HistoryItem } from "./transfer-history";

/** A transfer as the tab's pages show it. */
export type TransferEntry = {
  id: string;
  /** Whether this device sends the file, or receives it. */
  role: "sending" | "receiving";
  /** The presence key of the other device, which the Devices list names. */
  peer: string;
  /** The other device's name, as the Devices list last named it; null while it never did. */
  peerName: string | null;
  /** The file, as the sender's page has it, or as its invite describes it. */
  file: DirectFileInfo;
  state: TransferState;
};

/** How many invites a tab shows unanswered at once: one past it is dropped, unheard. */
export const MAX_WAITING_INVITES = 3;

/** The page of this tab that shows the clip now, as a transfer reaches the other devices. */
export type ShowingPage = {
  /** The clip it shows, by its `createdAt`: a transfer belongs to one clip, never its name. */
  clip: string;
  presenceKey: string;
  send: (signal: DirectSignal) => boolean;
  /**
   * The key the tab holds for the clip (null: none, or an unencrypted clip), which seals what
   * invites say of their files, and the history kept of them.
   */
  key: { keyId: string; key: CryptoKey } | null;
  /** When the clip expires (null: kept while in use): its history goes with it. */
  expiresAt: string | null;
  /** How many days a clip kept while in use lasts once last shown; null while not known. */
  keptDays: number | null;
  encrypted: boolean;
  /** The name the Devices list shows for a presence key; null for a device not listed. */
  deviceName: (presenceKey: string) => string | null;
};

/** What a tab's transfers need of the browser, which the tests replace. */
export type TransferDevices = {
  peers: PeerFactory;
  stunUrls: () => readonly string[];
  saving: FileSaving;
  newId: () => string;
  history: HistoryStore;
  now: () => number;
};

type Held =
  | { role: "sending"; clip: string; entry: TransferEntry; transfer: SendingTransfer; file: File }
  | { role: "receiving"; clip: string; entry: TransferEntry; transfer: ReceivingTransfer };

const DAY_MS = 24 * 60 * 60_000;

const isActive = (state: TransferState) => state.phase !== "done" && state.phase !== "ended";

/**
 * The direct transfers of one clip name in this tab, which every page of the tab shows: a
 * language switch mounts a new page, under a new presence key, while a file moves. Each goes
 * through the page that shows the clip now (`show`), and ends once the tab shows another clip
 * under the name. While one is active, leaving the tab asks first.
 */
export class TabTransfers {
  /** This tab's address, the same on each of its pages (`SignalLink.address`). */
  readonly address: string;
  private page: ShowingPage | null = null;
  /** The presence key the tab last showed the clip under, even once no page shows it. */
  private shownAs: string | null = null;
  private readonly held = new Map<string, Held>();
  private readonly listeners = new Set<() => void>();
  private leaveGuard: (() => void) | null = null;
  private snapshot: TransferEntry[] = [];
  /** The presence keys listed on the clip's channel, as last told (`present`); null before. */
  private listed: readonly string[] | null = null;
  /** The invites whose description is being read, which count toward `MAX_WAITING_INVITES`. */
  private readonly reading = new Set<string>();
  private readonly link: SignalLink;
  /** The transfers that ended, kept for the clip shown. */
  private readonly past: TabHistory;

  constructor(
    private readonly slug: string,
    private readonly devices: TransferDevices,
  ) {
    this.past = new TabHistory(devices.history, () => this.notify());
    this.address = devices.newId();
    this.link = {
      address: this.address,
      presenceKey: () => this.page?.presenceKey ?? "",
      send: (signal) => this.page?.send(signal) ?? false,
    };
  }

  /** The transfers, oldest first, until each is dismissed: the same array until one changes. */
  get list(): TransferEntry[] {
    return this.snapshot;
  }

  /** The transfers that ended, oldest first, kept on this device for the clip shown. */
  get history(): readonly HistoryItem[] {
    return this.past.list;
  }

  /** Forgets the history, here and where it is kept. */
  clearHistory(): void {
    this.past.clear();
  }

  /** Calls `listener` on each change of `list` or `history`; the function returned stops. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /**
   * `page` shows the clip from now: transfers go through it, the other ends hear its presence
   * key, and those of another clip under the name end. The function returned says it no longer
   * does, unless another page took over since.
   */
  show(page: ShowingPage): () => void {
    const moved = this.shownAs !== null && this.shownAs !== page.presenceKey;
    this.page = page;
    this.shownAs = page.presenceKey;
    const { clip: createdAt, key, encrypted } = page;
    void this.past.showing({
      slug: this.slug,
      createdAt,
      until: this.untilOf(page),
      key,
      encrypted,
    });
    for (const h of this.held.values()) {
      if (h.clip !== page.clip) h.transfer.cancel();
      else if (moved) h.transfer.moved();
    }
    return () => {
      if (this.page !== page) return;
      this.page = null;
      this.past.hidden();
    };
  }

  /** When the history of the clip `page` shows goes (`HistoryClip.until`). */
  private untilOf({ expiresAt, keptDays }: ShowingPage): number | null {
    if (expiresAt !== null) return Date.parse(expiresAt);
    return keptDays === null ? null : this.devices.now() + keptDays * DAY_MS;
  }

  /** A signal heard on the clip's channel: an invite to this page, or one of a transfer's. */
  heard(signal: DirectSignal): void {
    if (signal.event === "direct-invite") return void this.invited(signal);
    const h = this.held.get(signal.payload.id);
    h?.transfer.receive(signal);
  }

  /** Sends `file` to the device at presence key `to`, inviting it. */
  async send(to: string, file: File): Promise<void> {
    const page = this.page;
    if (!page) return;
    const id = this.devices.newId();
    const info: DirectFileInfo = { name: file.name, size: file.size, type: file.type };
    const invite = await describeFile(id, info, page.key?.key ?? null);
    // The clip shown changed meanwhile: the invite was for the one before.
    if (this.page?.clip !== page.clip) return;
    const entry: TransferEntry = {
      id,
      role: "sending",
      peer: to,
      peerName: page.deviceName(to),
      file: info,
      state: { phase: "waiting" },
    };
    const transfer = sendDirect({
      id,
      to,
      file,
      link: this.link,
      peers: this.devices.peers,
      stunUrls: this.devices.stunUrls(),
      invite,
      onState: (state) => this.changed(id, state, () => transfer.to),
    });
    this.held.set(id, { role: "sending", clip: page.clip, entry, transfer, file });
    this.changed(id, entry.state, () => transfer.to);
  }

  /**
   * Holds the bytes of every transfer sent to a device not among `present` (the presence keys
   * listed on the clip's channel; none while it isn't live), and lets those of the others go.
   */
  present(present: readonly string[]): void {
    this.listed = present;
    for (const h of this.held.values()) this.holdIfAway(h);
  }

  /** Holds a transfer sent to a device not listed now, once a list was given (`present`). */
  private holdIfAway(h: Held) {
    if (h.role === "sending" && this.listed) h.transfer.hold(!this.listed.includes(h.transfer.to));
  }

  /** The person's answer to transfer `id`, by what the page offers for its state. */
  act(id: string, action: TransferAction): void {
    const h = this.held.get(id);
    if (!h) return;
    if (action.do === "dismiss") {
      if (!isActive(h.entry.state)) this.held.delete(id);
      return this.notify();
    }
    if (action.do === "cancel") return h.transfer.cancel();
    if (h.role === "sending") {
      if (action.do === "choose") h.transfer.choose(action.code);
      // None of the codes offered is the receiver's: no code is.
      if (action.do === "mismatch") h.transfer.choose("");
      if (action.do === "retry" && !isActive(h.entry.state)) {
        this.held.delete(id);
        void this.send(h.entry.peer, h.file);
      }
    } else if (action.do !== "choose" && action.do !== "retry") h.transfer[action.do]();
  }

  private async invited(signal: Extract<DirectSignal, { event: "direct-invite" }>) {
    const page = this.page;
    const { id, from, to, presenceKey } = signal.payload;
    if (!page || to !== page.presenceKey || this.held.has(id)) return;
    const waiting = this.list.filter((e) => e.role === "receiving" && e.state.phase === "waiting");
    // Those still being read count too: invites heard together must not all pass.
    if (waiting.length + this.reading.size >= MAX_WAITING_INVITES || this.reading.has(id)) return;
    this.reading.add(id);
    const info = await describedFile(id, signal.payload, page.key?.key ?? null);
    this.reading.delete(id);
    if (!info || this.held.has(id) || this.page?.clip !== page.clip) return;
    const entry: TransferEntry = {
      id,
      role: "receiving",
      peer: presenceKey,
      peerName: page.deviceName(presenceKey),
      file: info,
      state: { phase: "waiting" },
    };
    const transfer = receiveDirect({
      id,
      sender: { address: from, presenceKey },
      info,
      link: this.link,
      peers: this.devices.peers,
      stunUrls: this.devices.stunUrls(),
      saving: this.devices.saving,
      onState: (state) => this.changed(id, state, () => transfer.from),
    });
    this.held.set(id, { role: "receiving", clip: page.clip, entry, transfer });
    this.changed(id, entry.state, () => transfer.from);
  }

  private changed(id: string, state: TransferState, peer: () => string) {
    const h = this.held.get(id);
    if (!h) return;
    const key = peer();
    const peerName = this.page?.deviceName(key) ?? h.entry.peerName;
    h.entry = { ...h.entry, state, peer: key, peerName };
    if (!isActive(state)) this.recordEnd(h, state);
    // The device it goes to may be another presence key now (an accept, a sealed `here`).
    this.holdIfAway(h);
    this.notify();
  }

  private recordEnd({ entry, clip }: Held, state: TransferState) {
    const outcome = state.phase === "ended" ? state.reason : "done";
    // A receiver that declined an invite took nothing worth recalling.
    if (entry.role === "receiving" && outcome === "declined") return;
    this.past.record(
      {
        id: entry.id,
        role: entry.role,
        name: entry.file.name,
        size: entry.file.size,
        peer: entry.peerName ?? "",
        at: this.devices.now(),
        outcome,
      },
      clip,
    );
  }

  private notify() {
    this.snapshot = [...this.held.values()].map((h) => h.entry);
    // Held for the tab's life, as the transfers are: it asks only while one is active.
    this.leaveGuard ??= guardLeaving(() => this.list.some((e) => isActive(e.state)));
    for (const listener of [...this.listeners]) listener();
  }
}

/** What a person can do with a transfer: which the page offers depends on its role and state. */
export type TransferAction =
  | { do: "cancel" | "dismiss" }
  /** The receiver's person answers the invite, or says whether the codes match. */
  | { do: "accept" | "decline" | "confirm" | "mismatch" }
  /** The sender's person picks the code the receiver shows. */
  | { do: "choose"; code: string }
  /** The sender's person sends the file of a transfer that ended to the same device again. */
  | { do: "retry" };

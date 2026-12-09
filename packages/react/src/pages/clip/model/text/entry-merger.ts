import { entryKeys, linkKeys, needsFold, SENDING_LINK_KINDS, tabMay } from "#/entities/clip";
import { api, ApiError, type ClipEntry, type TakenEntries } from "#/shared/api";
import { TextTooLarge } from "./save-errors";
import type { ClipSession } from "../session/clip-session";

/**
 * The entries write-only links' holders sent into the clip, as this page holds them: none known
 * (null); else those read and not yet merged, opened to their text where they open (`texts`, in
 * the order sent), which entries they are (`taken`), and where the merge of them stands:
 * "merging" (on its way), "full" (their text doesn't fit the clip's limit beside its own), or
 * "failed" (it couldn't be read or sent: asked again by `check`).
 */
export type PendingEntries = {
  texts: readonly string[];
  taken: TakenEntries;
  status: "merging" | "full" | "failed";
} | null;

/** How many times one check reads the entries again after another device took some of them. */
const MAX_ROUNDS = 3;

const entriesChanged = (err: unknown) => err instanceof ApiError && err.code === "entriesChanged";

/**
 * Merges what write-only links' holders sent into the clip into its text, on a page that may edit
 * it: reads the entries, opens them under the clip's key, each as one a link the clip holds sent
 * (`EntryKeys.openerOf`: one that doesn't open so merges nothing), and appends their text in the
 * write that takes them from the clip (`TextAppender.appendMerging`), so each is merged once
 * whichever device, or page of this tab, gets there first. Entries whose text doesn't fit the clip
 * wait, shown to copy or drop (`pending`).
 */
export class EntryMerger {
  private state: PendingEntries = null;
  private readonly listeners = new Set<() => void>();
  private running: Promise<void> | null = null;
  private askedAgain = false;
  /**
   * The text of each entry this page opened, by its `seq`, with the entry as it was sent: one
   * opened once is its link's holder's for good, so it keeps its text while it waits (`pending`)
   * though its link is turned off or replaced since, which would open it no more.
   */
  private readonly opened = new Map<number, { entry: string; text: string }>();

  constructor(private readonly session: ClipSession) {}

  /** The entries read and not merged; a stable value between changes, for React to read. */
  get pending(): PendingEntries {
    return this.state;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  private set(state: PendingEntries) {
    this.state = state;
    for (const listener of this.listeners) listener();
  }

  /** Whether this page may merge entries now: it shows a clip it may edit. */
  private mayMerge() {
    const { clip, heldKey, phase } = this.session.state;
    return phase.kind === "ready" && clip !== null && tabMay("edit", clip, heldKey);
  }

  /**
   * Reads the clip's entries and merges them (an append that takes them from the clip), one run
   * at a time: one asked while another runs runs after it, as entries may have come since it
   * read them. Resolves once the run it asked for, or the one run for it after, is done; never
   * throws.
   */
  readAndMerge(): Promise<void> {
    if (this.running) {
      this.askedAgain = true;
      return this.running;
    }
    const checked: Promise<void> = this.run().then(() => {
      this.running = null;
      if (!this.askedAgain) return;
      this.askedAgain = false;
      return this.readAndMerge();
    });
    this.running = checked;
    return checked;
  }

  /**
   * `readAndMerge`, for a clip that may hold entries no news told this page of: one holding a
   * link its holders send by, or known to hold some. Nothing asked of any other.
   */
  mergeMissed() {
    const { clip } = this.session.state;
    const sendable = clip?.links.some((link) => SENDING_LINK_KINDS.includes(link.kind)) ?? false;
    if (sendable || this.state !== null || (clip?.pendingEntries ?? 0) > 0)
      void this.readAndMerge();
  }

  /**
   * Merges the entries the clip is known to hold, before a change of its key, which the server
   * refuses while it holds any ("entriesPending"): nothing asked of a clip known to hold none.
   */
  async mergeKnown() {
    const { clip } = this.session.state;
    if (this.state !== null || (clip !== null && clip.pendingEntries > 0))
      await this.readAndMerge();
  }

  private async run() {
    // Read again after each merge, as more may have come, and after each lost to another device.
    for (let round = 0; round < MAX_ROUNDS; round++) {
      if (!this.mayMerge()) return this.set(null);
      if ((await this.mergeOnce()) === "done") return;
    }
    // Others kept taking them first: what is left shows, to try again. None is left after a
    // merge: entries that came since are read as a response tells of them (`useEntryMerging`).
    if (this.state) this.set({ ...this.state, status: "failed" });
  }

  /**
   * Reads the entries and merges those it read: "done" when none is left or they wait ("full",
   * "failed"); "again" once this page merged or dropped them, another device took some first, or
   * the clip's updates must be folded before it takes another: read again either way.
   */
  private async mergeOnce(): Promise<"done" | "again"> {
    const { state, slug, saver, appender, loader } = this.session;
    let read: PendingEntries = this.state;
    try {
      const listed = await api.entries(slug);
      const last = listed.entries.at(-1);
      if (last === undefined) {
        this.set(null);
        return "done";
      }
      // Opened only as one a link the clip holds sent: read with the entries, so none is lost
      // to a link given since. One this page opened before keeps its text (`textsOf`).
      const senders = await linkKeys.sendersOf(state.heldKey, listed.links);
      const open = entryKeys.openerOf(state.heldKey, listed.entryKey, senders);
      const opened = await this.textsOf(listed.entries, open);
      const texts = opened.filter((text): text is string => text !== null && text !== "");
      const taken = { through: last.seq, count: listed.entries.length };
      read = { texts, taken, status: "merging" };
      this.set(read);
      if (texts.length === 0) {
        // Nothing of them opens to text: taken from the clip, as nothing can merge them.
        await this.drop(taken);
      } else {
        // What this device owes the server first, a fold among it: an append then takes them.
        await saver.save({ keepalive: false });
        await state.serialize(() => appender.appendMerging(texts, taken));
      }
      this.set(null);
      return "again";
    } catch (err) {
      // Another device took some: its text is the clip's now, which a load brings.
      if (entriesChanged(err)) {
        await loader.reload();
        return "again";
      }
      // The clip holds as many updates as it may: the save before the next try folds them.
      if (needsFold(err)) {
        saver.oweFold();
        return "again";
      }
      if (read === null) return "done";
      if (err instanceof TextTooLarge) {
        this.set({ ...read, status: "full" });
        return "done";
      }
      return this.afterFailure(read);
    }
  }

  /**
   * What a merge that failed leaves: its response may be lost with the write committed, so the
   * clip is loaded and its entries read before the page says any wait. "again" when the server
   * holds none of `read` any more, their text loaded with the clip; else they wait as "failed".
   * Asked of the entries themselves: a load of a clip at the version held tells nothing new of
   * how many it holds, as sending one moves no version.
   */
  private async afterFailure(read: NonNullable<PendingEntries>): Promise<"done" | "again"> {
    const { slug, loader } = this.session;
    try {
      await loader.reload();
      const { entries } = await api.entries(slug);
      if (!entries.some((entry) => entry.seq <= read.taken.through)) {
        this.set(null);
        return "again";
      }
    } catch {
      // Unreachable still: they wait, to try again.
    }
    this.set({ ...read, status: "failed" });
    return "done";
  }

  /**
   * The text of each of `entries`, in their order: as this page opened it before (`opened`), else
   * as `open` opens it now, kept from then on; null for one that doesn't open. Forgets every
   * entry the clip no longer lists.
   */
  private async textsOf(
    entries: readonly ClipEntry[],
    open: (entry: ClipEntry) => Promise<string | null>,
  ): Promise<(string | null)[]> {
    const listed = new Set(entries.map((entry) => entry.seq));
    for (const seq of this.opened.keys()) if (!listed.has(seq)) this.opened.delete(seq);
    return Promise.all(
      entries.map(async (entry) => {
        const kept = this.opened.get(entry.seq);
        if (kept?.entry === entry.entry) return kept.text;
        const text = await open(entry);
        if (text !== null) this.opened.set(entry.seq, { entry: entry.entry, text });
        return text;
      }),
    );
  }

  private async drop(taken: TakenEntries) {
    const { clip } = this.session.state;
    if (!clip) return;
    await api.dropEntries({ slug: this.session.slug, createdAt: clip.createdAt }, taken);
  }

  /**
   * Drops the entries this page read and couldn't merge, unmerged, then reads what the clip holds
   * again. Resolves whether they were dropped, or another device took them first.
   */
  async discard(): Promise<boolean> {
    const held = this.state;
    if (!held) return true;
    try {
      await this.drop(held.taken);
    } catch (err) {
      if (!entriesChanged(err)) return false;
    }
    this.set(null);
    void this.readAndMerge();
    return true;
  }
}

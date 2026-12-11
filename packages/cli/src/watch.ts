import { ApiError } from "@copypaste/client/api";
import {
  channelsAgainst,
  grantRunsLow,
  LiveSyncLimitError,
  type TransportConnection,
} from "@copypaste/client/realtime";
import type { HeldKey } from "@copypaste/client/sealing";
import {
  type HeldClip,
  type LiveSyncSettings,
  parseClipMessage,
  type RealtimeGrant,
  SERVER_EVENTS,
} from "@copypaste/protocol/api";
import { connectTransport } from "@copypaste/realtime/live-sync";
import { CliError, describeFailure } from "./cli-error.ts";
import {
  type Cli,
  isSealed,
  openKeyFor,
  type LoadedClip,
  readClip,
  sealedRefusal,
  unlockedClip,
} from "./clips.ts";

/** How the channels followed stand to the clip loaded when the watch follows its own anew. */
const FOLLOW_AGAIN: ReadonlySet<ReturnType<typeof channelsAgainst>> = new Set(["moved", "another"]);

/** How often a watch without live sync asks whether the clip changed, in ms. */
export const POLL_MS = 5_000;

/** What a watch says while its name holds no clip, before one was ever shown. */
export const WAITING_FOR_CLIP = "No clip by that name yet. Waiting for one…\n";

/** What a watch learns of the clip its name holds: the clip, or that there is none now. */
type Seen = { clip: LoadedClip } | { clip: null };

/**
 * Follows the clip `slug` names until `signal` aborts, writing its text each time it changes (with
 * `json`, one line of JSON each: `{ slug, version, createdAt, text }`, or `{ slug, deleted }`):
 * live, through the site's realtime server, when `liveSync` names one and grants this device its
 * channel; else asking every `POLL_MS`. A name that holds no clip yet is said so once
 * (`WAITING_FOR_CLIP`), a clip deleted while watched each time, and the watch waits for the name
 * to hold one again. Throws for a burn-after-read clip, which reading deletes, and once the site
 * sends no more of its clips that day (`ApiError.outOfRoom`).
 */
export async function watchClip(
  cli: Cli,
  slug: string,
  {
    liveSync,
    signal,
    json,
  }: { liveSync: LiveSyncSettings | null; signal: AbortSignal; json: boolean },
): Promise<void> {
  let held: HeldClip | null = null;
  /** Whether the watch said it waits for the name to hold a clip, which it says once. */
  let saidWaiting = false;
  let key: HeldKey | null = null;
  let keyedFor: string | null = null;
  /** The channels the clip held names (`ClipMeta.channel`); null while it holds none. */
  let heldChannel: string | null = null;
  /** The text last written, of the clip held; null before any. */
  let written: string | null = null;

  /**
   * Writes the clip as it is now: with `json`, a line for each version; else its text, when it
   * isn't the text last written of that clip (a change of a setting, a link or a key writes
   * nothing).
   */
  async function show(seen: Seen) {
    const { clip } = seen;
    if (!clip) {
      if (held) {
        cli.io.stderr("The clip was deleted. Waiting for the name to hold one again.\n");
        if (json) cli.io.stdout(`${JSON.stringify({ slug, deleted: true })}\n`);
      } else if (!saidWaiting) cli.io.stderr(WAITING_FOR_CLIP);
      saidWaiting = true;
      held = null;
      heldChannel = null;
      written = null;
      return;
    }
    if (isSealed(clip)) throw sealedRefusal();
    if (keyedFor !== clip.keyId) [key, keyedFor] = [await openKeyFor(cli, clip), clip.keyId];
    const { text } = await readClip(cli, clip, key);
    const sameClip = held?.createdAt === clip.createdAt;
    if (json) {
      const { version, createdAt } = clip;
      cli.io.stdout(`${JSON.stringify({ slug, version, createdAt, text })}\n`);
    } else if (!sameClip || text !== written) {
      if (held) cli.io.stderr(`Changed at ${new Date().toLocaleTimeString()}\n`);
      cli.io.stdout(text.endsWith("\n") ? text : `${text}\n`);
    }
    written = text;
    held = { createdAt: clip.createdAt, version: clip.version, isOwner: clip.isOwner };
    heldChannel = clip.channel;
  }

  /**
   * The clip as it is now, its key opened when it comes locked (`unlockedClip`); undefined while
   * it is still as held.
   */
  async function load(): Promise<Seen | undefined> {
    try {
      if (!held) return { clip: await unlockedClip(cli, slug, (await cli.api.get(slug)).clip) };
      const changed = await cli.api.getIfChanged(slug, held);
      return changed ? { clip: await unlockedClip(cli, slug, changed.clip) } : undefined;
    } catch (err) {
      if (err instanceof ApiError && err.clipGone) return { clip: null };
      throw err;
    }
  }

  /** How the watch hears of changes now, and of which clip; undefined `forClip`: any (polling). */
  let following = null as Following | null;
  /** Whether the watch ended: a channel joined after it is stopped at once. */
  let over = false;
  async function follow() {
    if (over) return;
    following?.stop();
    following = null;
    const next = (liveSync && (await followLive(cli, slug, liveSync, reload))) || {
      stop: poll(reload),
      forClip: undefined,
    };
    if (over) next.stop();
    else following = next;
  }
  /**
   * Whether the channel followed is another clip's than the one held, under another key of it, or
   * one the clip left (`channelsAgainst`: its burn-after-read setting or its read links moved it):
   * the grant names which. A grant of the notices alone (the clip given a key between the load and
   * the grant) stays: its notices name every save, and the next key moves it on.
   */
  const followsAnother = () => {
    const forClip = following?.forClip;
    if (forClip === undefined) return false;
    if (forClip === null || held === null) return forClip !== held;
    const loaded = { createdAt: held.createdAt, keyId: keyedFor, channel: heldChannel };
    return FOLLOW_AGAIN.has(channelsAgainst(forClip, loaded));
  };

  // One load at a time, each after the last: a burst of events loads once more at most.
  let loading: Promise<void> = Promise.resolve();
  let failure: unknown = null;
  /**
   * Ends the watch on a failure no load can mend soon (a wrong passphrase, a sealed clip, a day of
   * reads spent).
   */
  const failed = new AbortController();
  const reload = () => {
    loading = loading
      .then(async () => {
        const seen = await load();
        if (seen) await show(seen);
        // A channel is one clip's under one key, burn-after-read setting and set of read links:
        // one made, deleted, made again, given another key or moved is heard on a new one.
        if (followsAnother()) await follow();
      })
      .catch((err: unknown) => {
        if (err instanceof CliError || (err instanceof ApiError && err.outOfRoom)) {
          failure ??= err;
          failed.abort();
        } else cli.io.stderr(`Couldn't load the clip: ${describeFailure(err)}\n`);
      });
    return loading;
  };

  await reload();
  if (failure) throw failure;
  await follow();
  try {
    await new Promise<void>((resolve) => {
      const ends = AbortSignal.any([signal, failed.signal]);
      if (ends.aborted) return resolve();
      ends.addEventListener("abort", () => resolve(), { once: true });
    });
  } finally {
    over = true;
    following?.stop();
  }
  await loading;
  if (failure) throw failure;
}

/** What the watch says when its channel stops hearing, and checks every `POLL_MS` instead. */
export const LIVE_SYNC_DOWN = `Live sync stopped; checking every ${POLL_MS / 1000} s until it's back.\n`;

/**
 * What the watch says when it can't follow the clip live from the start, or the server stops it at
 * one of its limits, and polls instead.
 */
export const liveSyncUnavailable = (err: unknown) =>
  `Live sync is unavailable (${describeFailure(err)}); checking every ${POLL_MS / 1000} s.\n`;

/** What the watch says when its channel hears again. */
export const LIVE_SYNC_BACK = "Live sync is back.\n";

/**
 * How a watch hears of changes: what stops it, and the clip its channel is of, under which key
 * (null: none yet; undefined: any, polling).
 */
type Following = {
  stop: () => void;
  forClip: { createdAt: string; keyId: string | null; channel: string | null } | null | undefined;
};

/** Calls `reload` every `POLL_MS`; returns what stops it. */
function poll(reload: () => Promise<void>): () => void {
  const timer = setInterval(() => void reload(), POLL_MS);
  return () => clearInterval(timer);
}

/**
 * Hears the server's events on the clip's channel and calls `reload` on each, and each time the
 * channel joins (what was announced before went unheard). While the channel isn't joined (a
 * dropped connection, a token refused, a topic ended), polls instead, saying so, until it joins
 * again. Returns how it follows; null when the site grants no channel (it has no live sync after
 * all) or the connection fails, said so.
 */
async function followLive(
  cli: Cli,
  slug: string,
  settings: LiveSyncSettings,
  reload: () => Promise<void>,
): Promise<Following | null> {
  let grant: RealtimeGrant;
  let connection: TransportConnection;
  try {
    grant = await cli.api.realtimeGrant(slug, {});
    connection = await connectTransport(settings)(async () => {
      if (grantRunsLow(grant)) grant = await cli.api.realtimeGrant(slug, {});
      return grant.token;
    });
  } catch (err) {
    cli.io.stderr(liveSyncUnavailable(err));
    return null;
  }
  const events = connection.channel(grant.eventsTopic);
  for (const event of SERVER_EVENTS) {
    events.onBroadcast(event, (payload) => {
      if (parseClipMessage(event, payload)) void reload();
    });
  }
  // Stopped, the channel may still report: realtime-js ends it a moment after it is closed.
  let stopped = false;
  // A drop the transport mends reads as an end for good, but at a limit of the server's, which is
  // said: polling covers each.
  let polling: (() => void) | null = null;
  events.join((status) => {
    if (stopped) return;
    if (status === "joined") {
      if (polling) cli.io.stderr(LIVE_SYNC_BACK);
      polling?.();
      polling = null;
      void reload();
      return;
    }
    // Told though it polls already: a limit met as the transport reconnects ends it for good.
    if (status !== "ended") cli.io.stderr(liveSyncUnavailable(new LiveSyncLimitError(status)));
    else if (!polling) cli.io.stderr(LIVE_SYNC_DOWN);
    polling ??= poll(reload);
  });
  const stop = () => {
    stopped = true;
    polling?.();
    connection.close();
  };
  const { forClip } = grant;
  return {
    stop,
    forClip: forClip && {
      createdAt: forClip.createdAt,
      keyId: forClip.keyId,
      channel: forClip.channel,
    },
  };
}

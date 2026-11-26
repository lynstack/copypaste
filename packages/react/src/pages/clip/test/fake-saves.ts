import { textFits } from "@copypaste/core/text-size";
import { refusalOfIssue } from "@copypaste/protocol/api";
import * as v from "valibot";
import { keyChangeBlockedByFiles, shownFileLiveness } from "#/entities/clip";
import type * as SharedApi from "#/shared/api";
import type { ClipPayload, SaveClipBody } from "#/shared/api";
import { fitsBroadcast, MAX_LOG_UPDATES, MAX_STORED_CRDT_STATE_BYTES } from "#/shared/config";
import { channelOf, FREE_CHANNEL, serverAnnounce } from "./fake-realtime";
import { fakeServer, tabCan } from "./fake-server";
import {
  appendedElsewhere,
  appendToClip,
  catchUpOf,
  isBesideOwnSave,
  savedElsewhere,
  serverText,
  stateWriteVersion,
} from "./fake-server-text";
import { clipFixture, type SentSaveBody, world } from "./fake-world";

/**
 * Mirrors the server's `changesKey`: whether `sent` turns encryption on or off, sends another
 * salt, or names another way the key is made.
 */
const changesKey = (clip: ClipPayload, sent: SaveClipBody) =>
  (sent.encrypted !== undefined && sent.encrypted !== clip.encrypted) ||
  (sent.salt !== undefined && sent.salt !== clip.salt) ||
  (sent.encrypted === true && sent.keyKind !== clip.keyKind);

/** Saves and appends of the clip's text, backed by `world`, as the server takes them. */
export function fakeSaves(actual: typeof SharedApi) {
  const { current, refuse, failWith, assertCan, once, carriedOut } = fakeServer(actual);
  /**
   * Like the server: a save behind the clip, refused with what it lacks when this tab may read the
   * text, of this clip, under the key it saves with.
   */
  const behind = (sent: SaveClipBody, clip: ClipPayload) => {
    const sameKey = sent.expectSalt === (clip.encrypted ? clip.salt : null);
    const readable = tabCan("readText", clip) && sameKey && sent.baseCreatedAt === clip.createdAt;
    const catchUp = readable ? catchUpOf(clip) : undefined;
    if (catchUp) world.caughtUp++;
    return refuse("stale", catchUp);
  };
  /** Like the server: who may change burn-after-read or encryption, and when. */
  const assertSettingsChange = (sent: SaveClipBody, clip: ClipPayload) => {
    // Like the server: every change counts, so only the creator may send one.
    if (sent.burnAfterRead !== undefined) assertCan("changeBurn");
    // Like the server (`checkUpdate`): chosen over a burn-after-read setting changed since.
    const burnBase = sent.baseBurnVersion;
    if (burnBase !== undefined && burnBase !== clip.burnVersion) {
      throw refuse("settingChanged");
    }
    if (!changesKey(clip, sent)) return;
    assertCan("changeEncryption");
    // Like the server (`checkUpdate`): a new key makes the stored text unreadable unless replaced.
    if (sent.content === undefined) {
      throw new actual.ApiError(400, "refused");
    }
    if (keyChangeBlockedByFiles(clip.files.map(shownFileLiveness))) {
      throw refuse("filesBlockEncryption");
    }
  };
  /** Like the server: appends `sent.update`, answering what was saved since its base. */
  const appendOnServer = async (sent: SaveClipBody & { update: string }) => {
    const first = world.savedFirst.shift();
    if (first) appendedElsewhere(first);
    const clip = current();
    assertCan("edit");
    const forcedStale = world.staleSaves > 0;
    if (forcedStale) world.staleSaves--;
    const after = isBesideOwnSave(sent, clip) ? clip.version : (sent.baseVersion ?? clip.version);
    // Like the server: nothing is stored over a version older than the last fold; every write of
    // the text folds, a test's own included.
    const folded = Math.max(world.snapshotVersion, stateWriteVersion(clip));
    // Like the server: a clip made again under the name is refused before its key is checked.
    if (sent.baseCreatedAt !== undefined && clip.createdAt !== sent.baseCreatedAt) {
      throw refuse("stale");
    }
    if (sent.expectSalt !== (clip.encrypted ? clip.salt : null)) {
      throw refuse("encryption");
    }
    if (forcedStale) throw refuse("stale");
    if (after < folded || after > clip.version) throw behind(sent, clip);
    if (world.failSave) {
      throw failWith(world.failSave, world.failSaveRetryAfterMs);
    }
    // Like the server: past its count of updates, or their bytes together.
    const bytes = world.log.reduce((n, u) => n + u.update.length, 0) + sent.update.length;
    if (
      world.log.length + 1 > (world.logCap ?? MAX_LOG_UPDATES) ||
      bytes > (world.logBytesCap ?? MAX_STORED_CRDT_STATE_BYTES)
    ) {
      throw refuse("logFull");
    }
    const seq = appendToClip(sent.update);
    if (sent.saveId) world.lastSave = { id: sent.saveId, version: seq };
    world.saves++;
    const missed = world.log.filter((u) => u.seq > after && u.seq < seq).map((u) => u.update);
    const { content: _content, state: _state, updates: _updates, ...meta } = current();
    // Like the server: every save is announced, an append with the update it stored.
    const update = !meta.burnAfterRead && fitsBroadcast(sent.update) ? sent.update : undefined;
    serverAnnounce({
      event: "saved",
      payload: {
        version: meta.version,
        createdAt: meta.createdAt,
        encrypted: meta.encrypted,
        ...(update !== undefined ? { update } : {}),
      },
    });
    if (world.loseNextAnswer) {
      world.loseNextAnswer = false;
      throw new actual.ApiError(0, "offline");
    }
    const log = {
      updates: world.log.length,
      bytes: world.log.reduce((n, u) => n + u.update.length, 0),
    };
    const answer = { created: false as const, clip: meta, missed, log };
    if (world.slow && serverText()?.includes(world.slow.marker)) {
      const { ms, until } = world.slow;
      await (until ?? new Promise((resolve) => setTimeout(resolve, ms)));
    }
    return answer;
  };
  /** Counts a save sent, whole or appended, as the server receives it. */
  const count = (slug: string, sent: SentSaveBody) => {
    world.saveAttempts++;
    world.bodies.push(sent);
    world.slugs.push(slug);
  };
  /** The body of a save as the route parses it. */
  const received = (sent: SentSaveBody): SaveClipBody => {
    // Like the route's `parseBody`: a body its schema refuses is the refusal a person can meet
    // (`refusalOfIssue`), else a 400, whatever the fake would make of it.
    const parsed = v.safeParse(actual.SaveClipRequest, sent, { abortEarly: true });
    if (parsed.success) return parsed.output;
    const code = refusalOfIssue(parsed.issues[0]);
    throw code ? refuse(code) : new actual.ApiError(400, "refused");
  };
  const appendSaved = async (slug: string, sent: SentSaveBody & { update: string }) => {
    count(slug, sent);
    return appendOnServer({ ...received(sent), update: sent.update });
  };
  /**
   * Like the server's `replaySave`: a save carried out before, for its creator, while the name
   * holds the clip it made or changed, answered with the clip as it is now.
   */
  const replaySave = (sent: SentSaveBody, { createdAt }: { createdAt: string }) => {
    const clip = world.clip;
    if (!clip || clip.createdAt !== createdAt || !clip.isOwner) return null;
    if (sent.createOnly) return { created: true as const, clip: current(), ownerToken: "owner" };
    const { content: _content, state: _state, updates: _updates, ...meta } = current();
    return { created: false as const, clip: meta, replayed: true as const };
  };
  const saveOnServer = async (sent: SaveClipBody, key: string | undefined) => {
    if (sent.burnAfterRead !== undefined) await world.burnGate;
    let body = sent;
    if (sent.createOnly && world.clip) {
      throw new actual.ApiError(409, "refused", {
        code: "nameTaken",
      });
    }
    // Like the server: a create that finds the clip already made only replaces its text, under
    // the key it meant to create.
    if (!sent.mustExist && !sent.createOnly && world.clip) {
      if (sent.state !== undefined) {
        throw new actual.ApiError(409, "refused", {
          code: "stale",
        });
      }
      const expectSalt = sent.encrypted ? (sent.salt ?? null) : null;
      // Like the server's `textSaveFromCreate`.
      body = { content: sent.content, expectSalt, saveId: sent.saveId, keyCheck: null };
    }
    const first =
      body.baseVersion !== undefined && body.content !== undefined && world.savedFirst.shift();
    if (first) world.clip = savedElsewhere(first);
    // Like the server: whether the requester may edit at all comes before the version and key.
    if (world.clip) assertCan("edit");
    const forcedStale = body.baseVersion !== undefined && world.staleSaves > 0;
    if (forcedStale) world.staleSaves--;
    const otherClip =
      body.baseCreatedAt !== undefined && world.clip && world.clip.createdAt !== body.baseCreatedAt;
    if (otherClip && body.content === undefined) {
      throw new actual.ApiError(409, "refused", {
        code: "replaced",
      });
    }
    if (forcedStale || otherClip) {
      throw new actual.ApiError(409, "refused", {
        code: "stale",
      });
    }
    const moved =
      body.baseVersion !== undefined &&
      world.clip !== null &&
      world.clip.version !== body.baseVersion &&
      !isBesideOwnSave(body, world.clip);
    if (moved && world.clip) throw behind(body, world.clip);
    const salt = world.clip?.encrypted ? world.clip.salt : null;
    const wrongKey = body.expectSalt !== undefined && body.expectSalt !== salt;
    if (world.clip && wrongKey) {
      throw new actual.ApiError(409, "refused", {
        code: "encryption",
      });
    }
    if (world.clip) assertSettingsChange(body, world.clip);
    if (world.failSave) {
      throw failWith(world.failSave, world.failSaveRetryAfterMs);
    }
    // Like the server's `assertTextFits` for plain text, against the site's limit now; the tab's
    // record is told of the refusal as the real client tells it (`onRefused`).
    const plain = !(body.encrypted ?? world.clip?.encrypted ?? false);
    if (
      plain &&
      body.content !== undefined &&
      !textFits(body.content, world.siteLimits.maxTextBytes)
    ) {
      actual.siteLimits.refusedWith("tooLarge");
      throw new actual.ApiError(413, "refused", { code: "tooLarge" });
    }
    const created = !world.clip && !body.mustExist;
    if (created) {
      world.clip = clipFixture({
        content: body.content ?? "",
        state: body.state ?? null,
        version: 0,
      });
    }
    const clip = current();
    // Like the server: text replaces the clip's, every update folded in.
    const folds = body.content !== undefined;
    if (folds) {
      world.log = [];
      world.snapshotVersion = clip.version + 1;
    }
    const keptUpdates = folds ? [] : clip.updates;
    if (body.content !== undefined) {
      world.stateWrite = {
        version: clip.version + 1,
        content: body.content,
        state: body.state ?? null,
      };
    }
    world.clip = {
      ...clip,
      content: body.content ?? clip.content,
      // Like the server: text saved without a state clears the stored one.
      state: body.content === undefined ? clip.state : (body.state ?? null),
      updates: keptUpdates,
      encrypted: body.encrypted ?? clip.encrypted,
      salt: body.encrypted === false ? null : (body.salt ?? clip.salt),
      // Like the server's `saveClip`: how the key is made goes with the key.
      ...(changesKey(clip, body)
        ? { keyKind: body.keyKind ?? null, kdfIterations: body.kdfIterations ?? null }
        : {}),
      burnAfterRead: body.burnAfterRead ?? clip.burnAfterRead,
      // Like the server: every change of the setting counts, its value new or not.
      burnVersion: clip.burnVersion + (body.burnAfterRead !== undefined ? 1 : 0),
      version: clip.version + 1,
    };
    if (body.saveId) world.lastSave = { id: body.saveId, version: clip.version + 1 };
    carriedOut(key, { createdAt: world.clip.createdAt });
    world.saves++;
    const { content: _content, state: _state, updates: _updates, ...meta } = world.clip;
    if (body.encrypted !== undefined) await world.settingGate;
    if (created) {
      // Like the server: tabs waiting on the free name hear of the new clip.
      serverAnnounce({ event: "changed", payload: {} }, FREE_CHANNEL);
    } else if (body.burnAfterRead !== undefined || body.encrypted !== undefined) {
      // Like the server: on the channel of the clip before the change, which its devices joined.
      serverAnnounce({ event: "changed", payload: {} }, channelOf(clip));
    } else if (body.content !== undefined) {
      const snapshot = meta.burnAfterRead ? undefined : body.snapshot;
      serverAnnounce(
        {
          event: "saved",
          payload: {
            version: meta.version,
            createdAt: meta.createdAt,
            encrypted: meta.encrypted,
            ...(snapshot !== undefined ? { snapshot } : {}),
          },
        },
        channelOf(clip),
      );
    }
    if (body.burnAfterRead !== undefined) await world.burnAnswerGate;
    if (world.loseNextAnswer) {
      world.loseNextAnswer = false;
      throw new actual.ApiError(0, "offline");
    }
    // Like the server: the answer is the row as this save wrote it, however late it arrives.
    const answer = created
      ? { created: true as const, clip: current(), ownerToken: "owner" }
      : { created: false as const, clip: meta };
    if (world.slow && body.content?.includes(world.slow.marker)) {
      const { ms, until } = world.slow;
      await (until ?? new Promise((resolve) => setTimeout(resolve, ms)));
    }
    return answer;
  };
  /** A save, under the key a keyed save (`api.save`) names; a text save names none. */
  const saveNamed = async (slug: string, body: SentSaveBody, key: string | undefined) => {
    world.savesInFlight++;
    count(slug, body);
    try {
      // Like the route: parsed first, then carried out once.
      const sent = received(body);
      // A server erroring answers no copy, a carried-out one included.
      if (world.failSave && world.failSave >= 500) {
        throw failWith(world.failSave, world.failSaveRetryAfterMs);
      }
      return await once(
        key,
        () => saveOnServer(sent, key),
        (done) => replaySave(body, done),
      );
    } finally {
      world.savesInFlight--;
    }
  };
  return {
    save: (slug: string, body: SentSaveBody, { idempotencyKey }: { idempotencyKey: string }) =>
      saveNamed(slug, body, idempotencyKey),
    saveText: (slug: string, body: SentSaveBody, _options: { keepalive?: boolean } = {}) =>
      saveNamed(slug, body, undefined),
    append: async (slug: string, body: SentSaveBody & { update: string }) => {
      world.savesInFlight++;
      try {
        return await appendSaved(slug, body);
      } finally {
        world.savesInFlight--;
      }
    },
  };
}

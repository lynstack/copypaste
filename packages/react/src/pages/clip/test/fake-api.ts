import { vi } from "vitest";
import { initialExpiry, keyLockOf, sealKeyCheck } from "#/entities/clip";
import type * as SharedApi from "#/shared/api";
import { type SiteLimits, offersLifetime } from "#/shared/config";
import { fakeKey, fakeLinkKey } from "./fake-crypto";
import { channelOf, serverAnnounce } from "./fake-realtime";
import { fakeSaves } from "./fake-saves";
import { fakeServer, tabCan } from "./fake-server";
import { world } from "./fake-world";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The real client the fakes were made over, whose `siteSettings` the test setup answers. */
let actualApi: typeof SharedApi.api | null = null;

/**
 * Has the site hold clips to `limits` and tell them from now on (the test setup's tell
 * `TEST_SITE_LIMITS`) to a tab that asks after.
 */
export function siteTells(limits: SiteLimits) {
  if (!actualApi) throw new Error("The fake API isn't loaded: import mock-clip-modules first");
  vi.mocked(actualApi.siteSettings).mockResolvedValue({ limits });
  world.siteLimits = limits;
}

/** What names a change, as the API's calls take it. */
type Named = Parameters<typeof SharedApi.api.remove>[1];

/**
 * The clip API, backed by `world`, every call of it faked. Each route checks the action table as
 * the server does (`assertCan`); a clip this tab may not read the text of loads sealed.
 */
export function fakeApi(actual: typeof SharedApi): typeof SharedApi {
  actualApi = actual.api;
  const { notFound, current, refuse, failWith, assertSameClip, assertCan, once, carriedOut } =
    fakeServer(actual);
  const get = async () => {
    world.gets++;
    if (world.failGet) {
      throw failWith(world.failGet, world.failGetRetryAfterMs);
    }
    // Read when asked for, answered once the gate opens: a 404 too.
    const clip = world.clip ? current() : null;
    if (world.getGate) await world.getGate;
    if (!clip) throw notFound();
    if (!tabCan("readText", clip)) {
      const sealed = {
        slug: clip.slug,
        sealed: true as const,
        createdAt: clip.createdAt,
        expiresAt: clip.expiresAt,
      };
      // Like `toSealed`, its key check sealed under the key its creator's passphrase or link
      // makes.
      const lock = keyLockOf(clip);
      if (!lock) {
        const noKey = { salt: null, keyCheck: null, keyKind: null, kdfIterations: null };
        return { clip: { ...sealed, encrypted: false as const, ...noKey } };
      }
      const keyed = { ...sealed, encrypted: true as const, salt: lock.salt };
      if (lock.kind === "link") {
        const keyCheck = await sealKeyCheck(fakeLinkKey(world.clipLinkSecret, lock.salt));
        return { clip: { ...keyed, keyCheck, keyKind: lock.kind, kdfIterations: null } };
      }
      const creatorsKey = fakeKey(world.clipPassphrase, lock.salt, lock.kdfIterations);
      const keyCheck = await sealKeyCheck(creatorsKey);
      const { kdfIterations } = lock;
      return { clip: { ...keyed, keyCheck, keyKind: lock.kind, kdfIterations } };
    }
    return { clip };
  };
  /** Like the server: 304 (null) while the clip is still as `held`, which a sealed one never is. */
  const getIfChanged = async (_slug: string, held: SharedApi.HeldClip) => {
    const clip = world.clip;
    const unchanged =
      clip !== null &&
      tabCan("readText", clip) &&
      clip.createdAt === held.createdAt &&
      clip.version === held.version &&
      clip.isOwner === held.isOwner;
    // A failing load fails whether or not it is conditional.
    if (!unchanged || world.failGet) return get();
    world.gets++;
    world.unchangedGets++;
    if (world.getGate) await world.getGate;
    return null;
  };
  /** Like the server: the clip under the name, the one the change names, if `action` may be. */
  const authorized = (action: Parameters<typeof assertCan>[0], ref?: SharedApi.ClipRef) => {
    const clip = current();
    if (ref) assertSameClip(ref);
    assertCan(action);
    return clip;
  };
  /** The refusal `code` names, with the status and words the server answers it with. */
  const refusal = (code: SharedApi.RefusalCode) => refuse(code);
  /** Like the server (`assertExpiryUnchanged`): chosen over an expiry changed since. */
  const assertExpiryUnchanged = (base: number) => {
    if (base !== current().expiryVersion) throw refusal("settingChanged");
  };
  /** Like the server (`announce`): every device on the clip's channel hears it changed. */
  const announceChanged = (clip: SharedApi.ClipPayload) =>
    serverAnnounce({ event: "changed", payload: {} }, channelOf(clip));
  /** Once `world.loseNextAnswer` asks: the write landed, but its answer never arrives. */
  const loseAnswerIfAsked = () => {
    if (!world.loseNextAnswer) return;
    world.loseNextAnswer = false;
    throw new actual.ApiError(0, "offline");
  };
  /** The clip as it is, without its text, as a change of a setting answers it. */
  const metaOf = (clip: SharedApi.ClipPayload) => {
    const { content: _content, state: _state, updates: _updates, ...meta } = clip;
    return meta;
  };
  /**
   * The clip moved to its next version with `expiresAt` by the change sent under `key`, answered
   * as its metadata.
   */
  const expiring = (expiresAt: string | null, key: string | undefined) => {
    const clip = current();
    // Like the server: every change of the expiry counts, its value new or not; one kept while in
    // use is kept for the site's days (`lifetimeChange`).
    const expiryVersion = clip.expiryVersion + 1;
    const keptDays = expiresAt === null ? world.siteLimits.keptWhileUsedDays : null;
    world.clip = { ...clip, expiresAt, keptDays, expiryVersion, version: clip.version + 1 };
    carriedOut(key, { createdAt: clip.createdAt });
    announceChanged(world.clip);
    return { clip: metaOf(world.clip) };
  };
  /** Like the server's replay of an expiry change: the clip as it is now, while it is the one. */
  const expiryReplay = ({ createdAt }: { createdAt: string }) =>
    world.clip?.createdAt === createdAt ? { clip: metaOf(current()) } : null;
  return {
    ...actual,
    takeClip: () => ({ requestedAt: Date.now(), res: get() }),
    api: {
      // The tab's record of the limits asks the real client, which the test setup answers.
      siteSettings: (options) => actual.api.siteSettings(options),
      // The page reads its live sync from its config; only clients other than it ask the site.
      liveSync: () => Promise.reject(new Error("The page never asks the site for its live sync")),
      get,
      getIfChanged,
      realtimeGrant: async () => {
        assertCan("liveSync");
        return {
          topic: "t",
          eventsTopic: "e",
          forClip: world.clip && {
            createdAt: world.clip.createdAt,
            burnAfterRead: world.clip.burnAfterRead,
          },
          token: "t",
          expiresAt: 0,
          ownerKey: { kty: "EC", crv: "P-256", x: "x", y: "y" },
          ownerBadge: null,
          issuedAt: 0,
        };
      },
      uploadFile: async (
        ref: SharedApi.ClipRef,
        meta: { salt: string | null },
        body: Blob,
        options?: { onProgress?: (loaded: number) => void },
      ) => {
        const held = authorized("attachFiles", ref);
        // Mirrors `register_clip_file_as_authorized`: sealed under the clip's key, then within
        // its file limit, then within the site's room.
        if (meta.salt !== (held.encrypted ? held.salt : null)) {
          throw refusal("fileEncryptionChanged");
        }
        const filesCap = world.filesCap ?? world.siteLimits.maxFiles;
        if (held.files.length >= filesCap) throw refusal("filesFull");
        if (world.siteStorageFull) throw refusal("storageFull");
        const failUpload = world.failUpload;
        if (typeof failUpload === "string") throw refusal(failUpload);
        if (failUpload !== null) throw new actual.ApiError(failUpload, "refused");
        world.uploadBodies.push(body);
        options?.onProgress?.(body.size);
        if (world.storageAnswers) {
          const n = world.uploadBodies.length;
          const file = {
            id: `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`,
            name: `upload-${n}`,
            mime: "text/plain",
            size: body.size,
            createdAt: new Date().toISOString(),
            // Like the server (`confirm_clip_file_as_authorized`): the site's days from now.
            expiresAt: new Date(
              Date.now() + world.siteLimits.fileLifetimeDays * DAY_MS,
            ).toISOString(),
          } satisfies SharedApi.ClipFile;
          // Like the server: attaching moves the clip's version on.
          const clip = current();
          world.clip = { ...clip, files: [...clip.files, file], version: clip.version + 1 };
          announceChanged(world.clip);
          return { file, clip: { createdAt: clip.createdAt, version: clip.version + 1 } };
        }
        // Every byte sent, then storage never answers, so the progress stays on screen.
        return new Promise<never>(() => {});
      },
      extend: (ref: SharedApi.ClipRef, minutes: number, base: number, named: Named) =>
        once(
          named.idempotencyKey,
          () =>
            new Promise<{ clip: SharedApi.ClipMeta }>((resolve, reject) => {
              const clip = authorized("extend", ref);
              assertExpiryUnchanged(base);
              // Like the server (`nextExpiry`): no time to add to a clip kept while in use.
              if (clip.expiresAt === null) throw refusal("neverExpires");
              const key = named.idempotencyKey;
              world.expiryRequests.push({
                minutes,
                base,
                // Like the server: the change moves the clip's version on.
                answer: (expiresAt) => resolve(expiring(expiresAt, key)),
                loseAnswer: (expiresAt) => {
                  expiring(expiresAt, key);
                  reject(new actual.ApiError(0, "offline"));
                },
                refuse: (status) => reject(new actual.ApiError(status, "refused")),
              });
            }),
          expiryReplay,
        ),
      setLifetime: (ref: SharedApi.ClipRef, ttl: number | null, base: number, named: Named) => {
        world.lifetimeRequests.push(named.idempotencyKey);
        return once(
          named.idempotencyKey,
          async () => {
            authorized("extend", ref);
            assertCan("changeLifetime");
            assertExpiryUnchanged(base);
            // Like the server (`nextExpiry`): only a lifetime the site offers.
            if (!offersLifetime(world.siteLimits, ttl)) throw refusal("lifetimeNotOffered");
            await world.lifetimeGate;
            const answer = expiring(initialExpiry(ttl), named.idempotencyKey);
            loseAnswerIfAsked();
            return answer;
          },
          expiryReplay,
        );
      },
      // Like the server (`revealClip`, `burn_clip`): reading the text unrevealed answers it
      // unburned; only a burn deletes it, under the key the reader was shown, and a burn sent
      // again is answered with the clip as it burned.
      reveal: (ref: SharedApi.ClipRef, request: { expectSalt: string | null }, named: Named) =>
        once(
          named.idempotencyKey,
          async () => {
            world.opens++;
            const clip = current();
            assertSameClip(ref);
            if (tabCan("readText", clip)) return { clip, burned: false };
            if (clip.salt !== request.expectSalt) throw refuse("encryption");
            world.clip = null;
            const burned = { ...clip, isOwner: false };
            carriedOut(named.idempotencyKey, { createdAt: clip.createdAt, burned });
            serverAnnounce({ event: "deleted", payload: { opened: true } }, channelOf(clip));
            loseAnswerIfAsked();
            return { clip: burned, burned: true };
          },
          ({ burned }) => (burned ? { clip: burned, burned: true } : null),
        ),
      remove: (ref: SharedApi.ClipRef, named: Named) =>
        once(
          named.idempotencyKey,
          async () => {
            await world.removeGate;
            if (world.failRemove) {
              throw new actual.ApiError(world.failRemove, "refused");
            }
            const clip = authorized("delete", ref);
            const deleted = channelOf(world.clip);
            world.clip = null;
            carriedOut(named.idempotencyKey, { createdAt: clip.createdAt, deleted: true });
            serverAnnounce({ event: "deleted", payload: {} }, deleted);
            loseAnswerIfAsked();
            return { ok: true as const };
          },
          ({ deleted }) => (deleted ? { ok: true as const } : null),
        ),
      fileUrl: async (_slug: string, fileId: string) => {
        authorized("readFiles");
        return { url: `https://storage.test/${fileId}` };
      },
      removeFile: async (ref: SharedApi.ClipRef, fileId: string) => {
        const clip = authorized("attachFiles", ref);
        if (!clip.files.some((f) => f.id === fileId)) {
          throw new actual.ApiError(404, "refused", { code: "fileNotFound" });
        }
        // Like the server: removing a file moves the clip's version on.
        const version = clip.version + 1;
        world.clip = { ...clip, files: clip.files.filter((f) => f.id !== fileId), version };
        announceChanged(world.clip);
        loseAnswerIfAsked();
        return { ok: true as const, clip: { createdAt: clip.createdAt, version } };
      },
      ...fakeSaves(actual),
    },
  };
}

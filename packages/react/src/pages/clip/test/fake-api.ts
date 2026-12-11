import { vi } from "vitest";
import { initialExpiry } from "#/entities/clip";
import type * as SharedApi from "#/shared/api";
import { type SiteLimits, offersLifetime, takesFiles } from "#/shared/config";
import { fakeEntries } from "./fake-entries";
import { fakeKeyChanges } from "./fake-key-changes";
import { fakeLinks } from "./fake-links";
import { serverAnnounce } from "./fake-realtime";
import { fakeSaves } from "./fake-saves";
import { fakeServer, proofsSent, provenKey, tabCan } from "./fake-server";
import { metaOf, world } from "./fake-world";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The real client the fakes were made over, whose `siteSettings` the test setup stubs. */
let actualApi: typeof SharedApi.api | null = null;
const realApi = () => {
  if (!actualApi) throw new Error("The fake API isn't loaded: import mock-clip-modules first");
  return actualApi;
};

/**
 * Has the site hold clips to `limits` and tell them from now on (the test setup's tell
 * `TEST_SITE_LIMITS`) to a tab that asks after.
 */
export function siteTells(limits: SiteLimits) {
  vi.mocked(realApi().siteSettings).mockResolvedValue({ limits });
  world.siteLimits = limits;
}

/** Has the site never answer a tab that asks its limits, which the tab then never knows. */
export function siteTellsNothing() {
  vi.mocked(realApi().siteSettings).mockReturnValue(new Promise(() => {}));
}

/** Has the site be out of reach of a tab that asks its limits, its other requests answered. */
export function siteFailsToTell() {
  vi.mocked(realApi().siteSettings).mockRejectedValue(new Error("offline"));
}

/** What names a change, as the API's calls take it. */
type Named = Parameters<typeof SharedApi.api.remove>[1];

/**
 * The clip API, backed by `world`, every call of it faked. Each route checks the action table as
 * the server does (`assertCan`); a clip this tab may not read the text of loads sealed.
 */
export function fakeApi(actual: typeof SharedApi): typeof SharedApi {
  actualApi = actual.api;
  const server = fakeServer(actual);
  const { notFound, current, refuse, failWith, assertSameClip, assertCan, assertCanWithKey } =
    server;
  const { once, carriedOut } = server;
  /**
   * Like the server's `getClip`: the clip, whole to a request proving what reading it needs, else
   * locked or sealed (`withheld`); 304 (null) to one holding it as it is (`held`), which a sealed
   * one never is. The proofs are the request's as it is sent. The clip is read when asked for, or
   * once the read gate opens; the response, a 404 included, is sent once the gate opens.
   */
  const load = async (held: SharedApi.HeldClip | null) => {
    world.gets++;
    if (world.failGet) {
      throw failWith(world.failGet, world.failGetRetryAfterMs);
    }
    const sent = world.clip ? proofsSent(world.clip.slug) : [];
    if (world.getReadGate) await world.getReadGate;
    const clip = world.clip ? current() : null;
    // Like the server's `answeredWhole` (`clip-get.ts`), by the proofs the request carried.
    const whole = clip !== null && tabCan("readText", clip, { sent });
    const unchanged =
      whole &&
      held !== null &&
      clip.createdAt === held.createdAt &&
      clip.version === held.version &&
      clip.isOwner === held.isOwner;
    if (unchanged) world.unchangedGets++;
    if (world.getGate) await world.getGate;
    if (unchanged) return null;
    if (!clip) throw notFound();
    // Like `find_and_renew_clip`, which reads the clip whole for any asker that holds it not as is.
    if (world.readsSpent) throw refuse(world.readsSpent);
    if (!whole) {
      const told = {
        slug: clip.slug,
        createdAt: clip.createdAt,
        version: clip.version,
        expiresAt: clip.expiresAt,
      };
      const { keyId, keySlots } = clip;
      // Like `withheld` (`clip-get.ts`): the locked form to one proving none of the key.
      if (clip.encrypted && keyId !== null && provenKey(clip, sent) === null) {
        return { clip: { ...told, locked: true as const, keyId, keySlots } };
      }
      // Like `toSealed`: an encrypted one's key id and slots, as its whole clip has them.
      const sealed = { ...told, sealed: true as const };
      if (!clip.encrypted || keyId === null) {
        return { clip: { ...sealed, encrypted: false as const, keyId: null } };
      }
      return { clip: { ...sealed, encrypted: true as const, keyId, keySlots } };
    }
    return { clip };
  };
  const get = async () => {
    const res = await load(null);
    if (!res) throw new Error("A load holding no clip was answered 304");
    return res;
  };
  const getIfChanged = (_slug: string, held: SharedApi.HeldClip) => load(held);
  /** Like the server: the clip under the name, the one the change names, if `action` may be. */
  const authorized = (action: Parameters<typeof assertCan>[0], ref?: SharedApi.ClipRef) => {
    const clip = current();
    if (ref) assertSameClip(ref);
    assertCan(action);
    return clip;
  };
  /** The refusal `code` names, with the status and message the server responds with. */
  const refusal = (code: SharedApi.RefusalCode) => refuse(code);
  /** Like the server (`assertExpiryUnchanged`): chosen over an expiry changed since. */
  const assertExpiryUnchanged = (base: number) => {
    if (base !== current().expiryVersion) throw refusal("settingChanged");
  };
  /** Like the server (`announce`): every device on the clip's channel hears it changed. */
  const announceChanged = (clip: SharedApi.ClipPayload) =>
    serverAnnounce({ event: "changed", payload: {} }, clip);
  /** Once `world.loseNextAnswer` asks: the write committed, but its response never arrives. */
  const loseAnswerIfAsked = () => {
    if (!world.loseNextAnswer) return;
    world.loseNextAnswer = false;
    throw new actual.ApiError(0, "offline");
  };
  /**
   * The clip moved to its next version with `expiresAt` by the change sent under `key`, returned
   * as its metadata.
   */
  const expiring = (expiresAt: string | null, key: string | undefined) => {
    const clip = current();
    // Like the server: every change of the expiry counts, its value new or not; one kept while in
    // use is kept for the site's days (`lifetimeChange`).
    const expiryVersion = clip.expiryVersion + 1;
    const keptDays = expiresAt === null ? world.siteLimits.keptWhileUsedDays : null;
    world.clip = { ...clip, expiresAt, keptDays, expiryVersion, version: clip.version + 1 };
    carriedOut(key, { kind: "change_expiry", createdAt: clip.createdAt });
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
      // The tab's record of the limits asks the real client, which the test setup stubs.
      siteSettings: (options) => actual.api.siteSettings(options),
      // The page reads its live sync from its config; only clients other than it ask the site.
      liveSync: () => Promise.reject(new Error("The page never asks the site for its live sync")),
      ...fakeLinks(server, loseAnswerIfAsked, actual.ApiError),
      // The editor reaches no clip by a link: the read-only link's view does.
      byLink: {
        get: () => Promise.reject(new Error("The editor never reads a clip by a link")),
        realtimeGrant: () => Promise.reject(new Error("The editor never follows a clip by a link")),
        fileUrl: () => Promise.reject(new Error("The editor never reads a file by a link")),
        inbox: () => Promise.reject(new Error("The editor never sends into a clip by a link")),
        sendEntry: () => Promise.reject(new Error("The editor never sends into a clip by a link")),
      },
      ...fakeEntries(server, actual.ApiError),
      get,
      getIfChanged,
      // Like the server (`grantRealtimeAccess`): the notices alone to one that may sync only with
      // the key it doesn't prove.
      realtimeGrant: async () => {
        assertCanWithKey("liveSync");
        const topic = tabCan("liveSync", world.clip) ? "t" : null;
        return {
          topic,
          eventsTopic: "e",
          // Whether it burns, told only beside the clip's channel.
          forClip: world.clip && {
            createdAt: world.clip.createdAt,
            burnAfterRead: topic === null ? null : world.clip.burnAfterRead,
            keyId: world.clip.keyId,
            channel: topic === null ? null : world.clip.channel,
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
        meta: { keyId: string | null; wrappedKey: string | null },
        body: Blob,
        options?: { onProgress?: (loaded: number) => void },
      ) => {
        // As the route: a site with no file store refuses before it reads the clip.
        if (!takesFiles(world.siteLimits)) throw refusal("filesOff");
        const held = authorized("attachFiles", ref);
        // Mirrors `register_clip_file_as_authorized`: sealed under the clip's key, its own key
        // wrapped beside it on an encrypted clip, then within its file limit, then within
        // the site's room.
        const underClipKey = meta.keyId === (held.encrypted ? held.keyId : null);
        if (!underClipKey || held.encrypted !== (meta.wrappedKey !== null)) {
          throw refusal("fileEncryptionChanged");
        }
        const filesCap = world.filesCap ?? world.siteLimits.maxFiles;
        if (held.files.length >= filesCap) throw refusal("filesFull");
        if (world.siteStorageFull) throw refusal("storageFull");
        // Like `register_clip_file_as_authorized`, which spends the file's size and rows last.
        if (world.addressSpent) throw refusal("addressBudgetSpent");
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
            wrappedKey: meta.wrappedKey,
          } satisfies SharedApi.ClipFile;
          // Like the server: attaching moves the clip's version on.
          const clip = current();
          world.clip = { ...clip, files: [...clip.files, file], version: clip.version + 1 };
          announceChanged(world.clip);
          return { file, clip: { createdAt: clip.createdAt, version: clip.version + 1 } };
        }
        // Every byte sent, then storage never responds, so the progress stays on screen.
        return new Promise<never>(() => {});
      },
      extend: (ref: SharedApi.ClipRef, minutes: number, base: number, named: Named) =>
        once(
          named.idempotencyKey,
          ["change_expiry"],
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
          ["change_expiry"],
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
      // Like the server (`revealClip`, `burn_on_reveal`): reading the text unrevealed returns it
      // unburned; only a burn deletes it, under the key the reader was shown, and a retried burn's
      // response is the clip as it burned.
      reveal: (ref: SharedApi.ClipRef, request: { expectKeyId: string | null }, named: Named) =>
        once(
          named.idempotencyKey,
          ["reveal"],
          async () => {
            world.opens++;
            const clip = current();
            assertSameClip(ref);
            // Like the server: an encrypted clip burns only for whoever proves its key.
            assertCan("reveal");
            if (tabCan("readText", clip)) return { clip, burned: false };
            if (clip.keyId !== request.expectKeyId) throw refuse("encryption");
            world.clip = null;
            const burned = { ...clip, isOwner: false };
            carriedOut(named.idempotencyKey, { kind: "reveal", createdAt: clip.createdAt, burned });
            serverAnnounce({ event: "deleted", payload: { revealed: true } }, clip);
            loseAnswerIfAsked();
            return { clip: burned, burned: true };
          },
          ({ burned }) => ({ clip: burned, burned: true }),
        ),
      remove: (ref: SharedApi.ClipRef, named: Named) =>
        once(
          named.idempotencyKey,
          ["delete"],
          async () => {
            await world.removeGate;
            if (world.failRemove) {
              throw new actual.ApiError(world.failRemove, "refused");
            }
            const clip = authorized("delete", ref);
            const deleted = world.clip;
            world.clip = null;
            carriedOut(named.idempotencyKey, { kind: "delete", createdAt: clip.createdAt });
            serverAnnounce({ event: "deleted", payload: {} }, deleted);
            loseAnswerIfAsked();
            return { ok: true as const };
          },
          () => ({ ok: true as const }),
        ),
      fileUrl: async (_slug: string, fileId: string) => {
        authorized("readFiles");
        // As `getFileUrl`: authorized first, then a site with no file store hands out no link.
        if (!takesFiles(world.siteLimits)) throw refusal("filesOff");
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
      ...fakeKeyChanges(actual),
    },
  };
}

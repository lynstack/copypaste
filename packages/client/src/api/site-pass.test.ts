import { DEFAULT_SITE_LIMITS } from "@copypaste/core/limits";
import { REFUSALS } from "@copypaste/core/refusals";
import { SITE_PASS_HEADER, SITE_UNLOCK_PATH } from "@copypaste/protocol/api";
import { describe, expect, it, vi } from "vitest";
import { createClipApi } from "./clip-api.ts";
import type { OwnerTokens } from "./clip-api.types.ts";
import type { SitePass } from "./site-pass.ts";

const PASSWORD = "open sesame";
const noOwnerTokens: OwnerTokens = {
  get: () => null,
  claim: () => null,
  set: () => {},
  drop: () => {},
};
const refusal = (code: "siteLocked" | "sitePasswordWrong") =>
  Response.json({ error: REFUSALS[code].error, code }, { status: REFUSALS[code].status });

/**
 * A site locked by `SITE_PASSWORD` as the proxy serves it: the API only to the pass it last gave,
 * which `POST SITE_UNLOCK_PATH` trades the password for. `paths` lists what each request asked for.
 */
function lockedSite() {
  let issued = 0;
  let valid: string | null = null;
  const paths: string[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    paths.push(url);
    if (url === SITE_UNLOCK_PATH) {
      const { password } = JSON.parse(String(init?.body)) as { password: string };
      if (password !== PASSWORD) return refusal("sitePasswordWrong");
      valid = `pass-${++issued}`;
      return Response.json({ locked: true, pass: valid });
    }
    const pass = new Headers(init?.headers).get(SITE_PASS_HEADER);
    if (pass === null || pass !== valid) return refusal("siteLocked");
    return Response.json({ limits: DEFAULT_SITE_LIMITS });
  });
  vi.stubGlobal("fetch", fetchMock);
  return {
    paths,
    /** Changes the password's passes, as an operator changing the password does. */
    lockAgain: () => void (valid = null),
    sentPasses: () =>
      fetchMock.mock.calls.map(([, init]) => new Headers(init?.headers).get(SITE_PASS_HEADER)),
  };
}

/** A pass held in memory, renewed with `password` (null: none to give). */
function heldPass(password: string | null, start: string | null = null) {
  let pass = start;
  const renew = vi.fn(async (unlock: (password: string) => Promise<string | null>) => {
    if (password === null) return null;
    pass = await unlock(password);
    return pass;
  });
  const sitePass: SitePass = { held: () => pass, renew };
  return { sitePass, renew, current: () => pass };
}

const clientOf = (sitePass?: SitePass, onRefused?: (code: string) => void) =>
  createClipApi({ url: (path) => path, ownerTokens: noOwnerTokens, sitePass, onRefused });

const SETTINGS = "/api/settings";

describe("a client through a locked site", () => {
  it("trades the password for a pass when refused, then sends the call again with it", async () => {
    const site = lockedSite();
    const { sitePass, renew, current } = heldPass(PASSWORD);
    const told: string[] = [];
    const api = clientOf(sitePass, (code) => void told.push(code));

    expect(await api.siteSettings()).toEqual({ limits: DEFAULT_SITE_LIMITS });
    expect(site.paths).toEqual([SETTINGS, SITE_UNLOCK_PATH, SETTINGS]);
    expect(site.sentPasses()).toEqual([null, null, "pass-1"]);
    expect(renew).toHaveBeenCalledOnce();
    expect(current()).toBe("pass-1");
    expect(told).toEqual([]);
  });

  it("renews a pass kept from before that the site no longer takes", async () => {
    const site = lockedSite();
    const { sitePass, renew, current } = heldPass(PASSWORD, "pass-of-an-old-password");
    expect(await clientOf(sitePass).siteSettings()).toEqual({ limits: DEFAULT_SITE_LIMITS });
    expect(site.sentPasses()).toEqual(["pass-of-an-old-password", null, "pass-1"]);
    expect(renew).toHaveBeenCalledOnce();
    expect(current()).toBe("pass-1");
  });

  it("renews again when the site later stops taking the new pass", async () => {
    const site = lockedSite();
    const { sitePass, renew } = heldPass(PASSWORD);
    const api = clientOf(sitePass);
    await api.siteSettings();
    site.lockAgain();
    expect(await api.siteSettings()).toEqual({ limits: DEFAULT_SITE_LIMITS });
    expect(renew).toHaveBeenCalledTimes(2);
    expect(site.sentPasses().slice(3)).toEqual(["pass-1", null, "pass-2"]);
  });

  it("sends the pass held on every call, asking for none while it is good", async () => {
    const site = lockedSite();
    const { sitePass, renew } = heldPass(PASSWORD);
    const api = clientOf(sitePass);
    await api.siteSettings();
    await api.liveSync().catch(() => {});
    expect(site.paths.slice(3)).toEqual(["/api/live-sync"]);
    expect(site.sentPasses().slice(3)).toEqual(["pass-1"]);
    expect(renew).toHaveBeenCalledOnce();
  });

  it("renews once for calls refused together, each sent again with the one pass", async () => {
    const site = lockedSite();
    const { sitePass, renew } = heldPass(PASSWORD);
    const api = clientOf(sitePass);
    await Promise.all([api.siteSettings(), api.siteSettings(), api.siteSettings()]);
    expect(renew).toHaveBeenCalledOnce();
    expect(site.paths.filter((path) => path === SITE_UNLOCK_PATH)).toHaveLength(1);
    expect(site.sentPasses().filter((pass) => pass === "pass-1")).toHaveLength(3);
  });

  it("sends again with a pass another call got meanwhile, without renewing", async () => {
    const site = lockedSite();
    await clientOf(heldPass(PASSWORD).sitePass).siteSettings();
    // Sent with none; by its refusal, another call had renewed it.
    const held = vi.fn<() => string | null>().mockReturnValueOnce(null).mockReturnValue("pass-1");
    const renew = vi.fn<SitePass["renew"]>();
    expect(await clientOf({ held, renew }).siteSettings()).toEqual({ limits: DEFAULT_SITE_LIMITS });
    expect(renew).not.toHaveBeenCalled();
    expect(site.sentPasses().slice(3)).toEqual([null, "pass-1"]);
  });

  it("leaves the refusal standing when no pass comes, sending the call once", async () => {
    const site = lockedSite();
    const told: string[] = [];
    const api = clientOf(heldPass(null).sitePass, (code) => void told.push(code));
    await expect(api.siteSettings()).rejects.toMatchObject({ status: 401, code: "siteLocked" });
    expect(site.paths).toEqual([SETTINGS]);
    expect(told).toEqual(["siteLocked"]);
  });

  it("throws sitePasswordWrong for a wrong password, told, not sending the call again", async () => {
    const site = lockedSite();
    const told: string[] = [];
    const api = clientOf(heldPass("guess").sitePass, (code) => void told.push(code));
    await expect(api.siteSettings()).rejects.toMatchObject({
      status: 401,
      code: "sitePasswordWrong",
    });
    expect(site.paths).toEqual([SETTINGS, SITE_UNLOCK_PATH]);
    expect(told).toEqual(["sitePasswordWrong"]);
  });

  it("sends a call again once only, though the new pass is refused too", async () => {
    const site = lockedSite();
    const { sitePass } = heldPass(PASSWORD);
    const api = clientOf({
      held: sitePass.held,
      renew: async (unlock) => {
        const pass = await sitePass.renew(unlock);
        site.lockAgain();
        return pass;
      },
    });
    await expect(api.siteSettings()).rejects.toMatchObject({ code: "siteLocked" });
    expect(site.paths).toEqual([SETTINGS, SITE_UNLOCK_PATH, SETTINGS]);
  });

  it("hears null from unlock on a site with no password, leaving the refusal", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url === SITE_UNLOCK_PATH ? Response.json({ locked: false }) : refusal("siteLocked"),
      ),
    );
    let answered: string | null = "unset";
    const api = clientOf({
      held: () => null,
      renew: async (unlock) => (answered = await unlock(PASSWORD)),
    });
    await expect(api.siteSettings()).rejects.toMatchObject({ code: "siteLocked" });
    expect(answered).toBeNull();
  });

  it("never asks for a pass without a SitePass, as a page's browser sends its cookie", async () => {
    const site = lockedSite();
    await expect(clientOf().siteSettings()).rejects.toMatchObject({ code: "siteLocked" });
    expect(site.paths).toEqual([SETTINGS]);
  });
});

import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ApiError } from "@copypaste/client/api";
import { describe, expect, it, vi } from "vitest";
import { CliError, failureOf } from "./cli-error.ts";
import { writeConfig } from "./config-file.ts";
import {
  fileSitePass,
  SITE_PASSES_FOLDER,
  SITE_PASSWORD_ENV,
  sitePasswordNeeded,
} from "./site-pass-file.ts";
import { ioDouble } from "./test/io-double.ts";

const SERVER = "https://copy.example/paste";
const PASSWORD = "open sesame";
const PASS = "1800000000000.c2lnbmF0dXJl";
/** The environment of a run whose site, `COPYPASTE_URL`, is `SERVER`, with its password. */
const OWN_SITE = { COPYPASTE_URL: `${SERVER}/`, [SITE_PASSWORD_ENV]: PASSWORD };

const configFolder = () => mkdtempSync(path.join(tmpdir(), "copypaste-config-"));
/** An `unlock` that gives `PASS` for `PASSWORD`, as the site does. */
const unlockGiving = (pass: string | null = PASS) =>
  vi.fn(async (password: string) => {
    if (password !== PASSWORD) throw new ApiError(401, "refused", { code: "sitePasswordWrong" });
    return pass;
  });

describe("fileSitePass", () => {
  it("trades the environment's password, keeping only the pass, for every later run", async () => {
    const folder = configFolder();
    const { io, written } = ioDouble({ env: OWN_SITE });
    const sitePass = fileSitePass(folder, SERVER, io);
    expect(sitePass.held()).toBeNull();
    const unlock = unlockGiving();

    expect(await sitePass.renew(unlock)).toBe(PASS);
    expect(unlock).toHaveBeenCalledExactlyOnceWith(PASSWORD);
    expect(sitePass.held()).toBe(PASS);
    expect(fileSitePass(folder, SERVER, ioDouble().io).held()).toBe(PASS);
    expect(written.asked).toEqual([]);

    const at = path.join(folder, SITE_PASSES_FOLDER);
    const [name, ...others] = readdirSync(at);
    expect(others).toEqual([]);
    const file = path.join(at, name ?? "");
    expect(readFileSync(file, "utf8")).toBe(PASS);
    expect(name).not.toContain("copy.example");
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(statSync(at).mode & 0o777).toBe(0o700);
  });

  it("holds none from an empty file", async () => {
    const folder = configFolder();
    const io = ioDouble({ env: OWN_SITE }).io;
    await fileSitePass(folder, SERVER, io).renew(unlockGiving());
    const at = path.join(folder, SITE_PASSES_FOLDER);
    writeFileSync(path.join(at, readdirSync(at)[0] ?? ""), "");
    expect(fileSitePass(folder, SERVER, io).held()).toBeNull();
  });

  it("holds each site's pass apart", async () => {
    const folder = configFolder();
    const io = ioDouble({ env: OWN_SITE }).io;
    await fileSitePass(folder, SERVER, io).renew(unlockGiving());
    expect(fileSitePass(folder, "https://copy.example", io).held()).toBeNull();
  });

  it("asks the password at a terminal, without the environment's", async () => {
    const { io, written } = ioDouble({ interactive: true, answers: [PASSWORD] });
    const unlock = unlockGiving();
    expect(await fileSitePass(configFolder(), SERVER, io).renew(unlock)).toBe(PASS);
    expect(written.asked).toEqual([`Password of ${SERVER}: `]);
    expect(unlock).toHaveBeenCalledExactlyOnceWith(PASSWORD);
  });

  it.each([
    ["without a terminal", ioDouble().io, sitePasswordNeeded(SERVER)],
    [
      "given none at the terminal",
      ioDouble({ interactive: true, answers: [""] }).io,
      "No site password given.",
    ],
    [
      "its password set for another site",
      ioDouble({ env: { ...OWN_SITE, COPYPASTE_URL: "https://copy.example" } }).io,
      sitePasswordNeeded(SERVER),
    ],
    [
      "its password set with no site named",
      ioDouble({ env: { [SITE_PASSWORD_ENV]: PASSWORD } }).io,
      sitePasswordNeeded(SERVER),
    ],
  ])("refuses as the site locked, %s, asking the site nothing", async (_, io, message) => {
    const unlock = unlockGiving();
    const renewing = fileSitePass(configFolder(), SERVER, io).renew(unlock);
    await expect(renewing).rejects.toEqual(new CliError("refused", message, "siteLocked"));
    expect(failureOf(await renewing.catch((err: unknown) => err))).toEqual({
      kind: "refused",
      code: "siteLocked",
      message,
    });
    expect(unlock).not.toHaveBeenCalled();
  });

  it("trades the environment's password with the default site the config keeps", async () => {
    const xdg = configFolder();
    writeConfig(path.join(xdg, "copypaste"), { server: SERVER });
    const io = ioDouble({ env: { XDG_CONFIG_HOME: xdg, [SITE_PASSWORD_ENV]: PASSWORD } }).io;
    const unlock = unlockGiving();
    expect(await fileSitePass(configFolder(), SERVER, io).renew(unlock)).toBe(PASS);
    expect(unlock).toHaveBeenCalledExactlyOnceWith(PASSWORD);
    // COPYPASTE_URL names the default site over the config's.
    const elsewhere = { XDG_CONFIG_HOME: xdg, COPYPASTE_URL: "https://copy.example" };
    const other = ioDouble({ env: { ...elsewhere, [SITE_PASSWORD_ENV]: PASSWORD } }).io;
    const refused = fileSitePass(configFolder(), SERVER, other).renew(unlockGiving());
    await expect(refused).rejects.toMatchObject({ code: "siteLocked" });
  });

  it("asks at a terminal, naming the site, when the environment's password is another's", async () => {
    const env = { ...OWN_SITE, COPYPASTE_URL: "https://copy.example" };
    const { io, written } = ioDouble({ env, interactive: true, answers: [PASSWORD] });
    const unlock = unlockGiving();
    expect(await fileSitePass(configFolder(), SERVER, io).renew(unlock)).toBe(PASS);
    expect(written.asked).toEqual([`Password of ${SERVER}: `]);
  });

  it("keeps nothing for a wrong password, which it throws as the site refused it", async () => {
    const folder = configFolder();
    const io = ioDouble({ env: { ...OWN_SITE, [SITE_PASSWORD_ENV]: "guess" } }).io;
    const sitePass = fileSitePass(folder, SERVER, io);
    const err = await sitePass.renew(unlockGiving()).catch((thrown: unknown) => thrown);
    expect(failureOf(err)).toEqual({
      kind: "refused",
      code: "sitePasswordWrong",
      message: "Wrong site password.",
    });
    expect(sitePass.held()).toBeNull();
    expect(readdirSync(folder)).toEqual([]);
  });

  it("keeps nothing from a site with no password", async () => {
    const folder = configFolder();
    const io = ioDouble({ env: OWN_SITE }).io;
    const sitePass = fileSitePass(folder, SERVER, io);
    expect(await sitePass.renew(unlockGiving(null))).toBeNull();
    expect(sitePass.held()).toBeNull();
    expect(readdirSync(folder)).toEqual([]);
  });

  it("still serves the run the pass it can't keep", async () => {
    const folder = configFolder();
    // A file where the passes' folder goes: nothing can be written there.
    writeFileSync(path.join(folder, SITE_PASSES_FOLDER), "");
    const io = ioDouble({ env: OWN_SITE }).io;
    const sitePass = fileSitePass(folder, SERVER, io);
    expect(await sitePass.renew(unlockGiving())).toBe(PASS);
    expect(sitePass.held()).toBe(PASS);
    expect(readdirSync(folder)).toEqual([SITE_PASSES_FOLDER]);
  });
});

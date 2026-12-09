import { spawn } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  attach,
  clipLink,
  clipName,
  editor,
  encryptClip,
  expectPreview,
  getClipApi,
  giveLink,
  giveReadLink,
  saved,
  typeAt,
  typeInEditor,
} from "@copypaste/e2e/clip-page";
import { BASE_PATH, LOCKED_SITE_PASSWORD } from "@copypaste/e2e/servers";
import { expect, test } from "@copypaste/e2e/test";
import { LOCKED_PORT } from "./locked-site.ts";
import { EXIT_CODES } from "../src/cli-error.ts";
import { REFUSAL_WORDS } from "../src/failure-words.ts";
import { SITE_PASSWORD_ENV } from "../src/site-pass-file.ts";
import { LIVE_SYNC_DOWN, WAITING_FOR_CLIP } from "../src/watch.ts";

// The CLI as published (its build, `dist/`) against the host's build on the local stack: what
// one writes the other reads, unencrypted and encrypted, live and as files.

const CLI = path.resolve(import.meta.dirname, "../dist/copypaste.mjs");

/** A device running the CLI: its own config folder, so its own owner tokens. */
async function cliDevice(baseURL: string) {
  const home = await mkdtemp(path.join(tmpdir(), "copypaste-cli-"));
  // The developer's own passphrase and site password, if set, are never what a test means.
  const {
    COPYPASTE_PASSPHRASE: _ours,
    COPYPASTE_SITE_PASSWORD: _ourSite,
    ...inherited
  } = process.env;
  const env = { ...inherited, COPYPASTE_URL: `${baseURL}${BASE_PATH}`, XDG_CONFIG_HOME: home };
  const start = (args: string[], extra: Record<string, string> = {}) =>
    spawn(process.execPath, [CLI, ...args], { env: { ...env, ...extra } });

  /** Runs the CLI to its end, `input` on its standard input, with `env` added to its own. */
  function run(
    args: string[],
    {
      input = "",
      passphrase,
      env: added = {},
    }: { input?: string; passphrase?: string; env?: Record<string, string> } = {},
  ) {
    const child = start(args, {
      ...added,
      ...(passphrase === undefined ? {} : { COPYPASTE_PASSPHRASE: passphrase }),
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.stdin.end(input);
    return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) =>
      child.on("close", (code) => resolve({ code, stdout, stderr })),
    );
  }

  /** Starts a watch, whose output so far `output()` reads, until `stop()`. */
  function watch(name: string, passphrase?: string) {
    const child = start(["watch", name], passphrase ? { COPYPASTE_PASSPHRASE: passphrase } : {});
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    const ended = new Promise<number | null>((resolve) => child.on("close", resolve));
    /** Stops the watch with `signal`; resolves with its exit code. */
    const stop = (signal: "SIGINT" | "SIGTERM" = "SIGINT") => {
      child.kill(signal);
      return ended;
    };
    return { output: () => stdout, notes: () => stderr, stop };
  }

  return { home, run, watch };
}

test.describe("the CLI", () => {
  test("puts text a page shows, and gets what the page types after", async ({ page, baseURL }) => {
    const cli = await cliDevice(baseURL ?? "");
    const name = clipName();
    const put = await cli.run(["put", name], { input: "from the terminal" });
    expect(put).toMatchObject({ code: 0, stdout: `${baseURL}${clipLink(name)}\n` });

    await page.goto(clipLink(name));
    await expect(editor(page)).toHaveText("from the terminal");
    await typeInEditor(page, "typed on the page");
    await expect(saved(page)).toBeAttached();
    expect(await cli.run(["get", name])).toMatchObject({ code: 0, stdout: "typed on the page" });
  });

  test("makes a clip under a fresh name when given none", async ({ baseURL }) => {
    const cli = await cliDevice(baseURL ?? "");
    const put = await cli.run(["put"], { input: "no name given" });
    expect(put.code).toBe(0);
    const link = put.stdout.trim();
    expect(link).toMatch(
      new RegExp(`^${baseURL}${BASE_PATH}/clip#[a-z]+-[a-z]+-[a-z]+-[a-z]+-\\d{4}$`),
    );
    expect(await cli.run(["get", link])).toMatchObject({ code: 0, stdout: "no name given" });
  });

  test("appends to a clip a page has open, which shows it at once", async ({ page, baseURL }) => {
    const cli = await cliDevice(baseURL ?? "");
    const name = clipName();
    await page.goto(clipLink(name));
    await typeInEditor(page, "typed on the page");
    await expect(saved(page)).toBeAttached();

    expect((await cli.run(["append", name], { input: ", added by the terminal" })).code).toBe(0);
    await expect(editor(page)).toHaveText("typed on the page, added by the terminal");
    await typeAt(page, "ControlOrMeta+End", "!");
    await expect(saved(page)).toBeAttached();
    expect((await cli.run(["get", name])).stdout).toBe("typed on the page, added by the terminal!");
  });

  test("makes an encrypted clip a page unlocks, and reads its reply", async ({
    page,
    baseURL,
    request,
  }) => {
    const cli = await cliDevice(baseURL ?? "");
    const name = clipName();
    const passphrase = "correct horse";
    const put = await cli.run(["put", name, "--encrypt"], { input: "secret words", passphrase });
    expect(put.code).toBe(0);
    const stored = await (await getClipApi(request, name)).json();
    // Locked to a request proving none of its key.
    expect(stored.clip).toMatchObject({ locked: true });
    expect(JSON.stringify(stored)).not.toContain("secret words");

    await page.goto(clipLink(name));
    await page.getByRole("textbox", { name: "Passphrase" }).fill(passphrase);
    await page.getByRole("button", { name: "Unlock" }).click();
    await expect(editor(page)).toHaveText("secret words");
    await typeInEditor(page, "secret reply");
    await expect(saved(page)).toBeAttached();

    expect(await cli.run(["get", name], { passphrase })).toMatchObject({
      code: 0,
      stdout: "secret reply",
    });
    expect(await cli.run(["get", name], { passphrase: "wrong" })).toMatchObject({
      code: EXIT_CODES.passphrase,
      stderr: "copypaste: Wrong passphrase.\n",
    });
    expect(await cli.run(["get", name])).toMatchObject({
      code: EXIT_CODES.passphrase,
      stderr: "copypaste: This clip is encrypted. Set COPYPASTE_PASSPHRASE to its passphrase.\n",
    });
  });

  test("reads an encrypted clip by a read-only link a page gave, asking no passphrase", async ({
    page,
    baseURL,
  }) => {
    const cli = await cliDevice(baseURL ?? "");
    const name = clipName();
    await page.goto(clipLink(name));
    await typeInEditor(page, "words for readers");
    await expect(saved(page)).toBeAttached();
    await encryptClip(page, "correct horse");
    const link = await giveReadLink(page);

    expect(await cli.run(["get", link])).toMatchObject({
      code: 0,
      stdout: "words for readers",
      stderr: "",
    });
    const json = JSON.parse((await cli.run(["get", link, "--json"])).stdout) as object;
    expect(json).toMatchObject({ slug: null, url: link, encrypted: true });
    expect(await cli.run(["put", link], { input: "no" })).toMatchObject({
      code: EXIT_CODES.usage,
      stderr: "copypaste: That is a read-only link: only copypaste get reads it.\n",
    });
  });

  test("sends into an encrypted clip by a write-only link a page gave, which the page merges", async ({
    page,
    baseURL,
  }) => {
    const cli = await cliDevice(baseURL ?? "");
    const name = clipName();
    await page.goto(clipLink(name));
    await typeInEditor(page, "kept words");
    await expect(saved(page)).toBeAttached();
    await encryptClip(page, "correct horse");
    const link = await giveLink(page, "write");

    expect(await cli.run(["send", link], { input: "sent by the cli" })).toMatchObject({
      code: 0,
      stdout: "",
      stderr: "Sent.\n",
    });
    await expect(editor(page)).toHaveText(/kept words\s*sent by the cli/);
    expect(await cli.run(["get", link])).toMatchObject({
      code: EXIT_CODES.usage,
      stderr: "copypaste: That is a write-only link: only copypaste send sends by it.\n",
    });
  });

  test("watches a clip live, writing each change a page makes", async ({ page, baseURL }) => {
    const cli = await cliDevice(baseURL ?? "");
    const name = clipName();
    await page.goto(clipLink(name));
    await typeInEditor(page, "first version");
    await expect(saved(page)).toBeAttached();

    const watching = cli.watch(name);
    try {
      await expect.poll(watching.output).toBe("first version\n");
      await typeInEditor(page, "second version");
      await expect.poll(watching.output).toBe("first version\nsecond version\n");
      // Heard on the clip's channel, not by asking now and then: none refused, or never joined.
      expect(watching.notes()).not.toContain("Live sync is unavailable");
      expect(watching.notes()).not.toContain(LIVE_SYNC_DOWN);
    } finally {
      watching.stop();
    }
  });

  test("waits for a clip to be made, and ends as done when asked to stop", async ({ baseURL }) => {
    const cli = await cliDevice(baseURL ?? "");
    const name = clipName();
    const watching = cli.watch(name);
    await expect.poll(watching.notes).toContain(WAITING_FOR_CLIP);
    expect((await cli.run(["put", name], { input: "made" })).code).toBe(0);
    await expect.poll(watching.output).toBe("made\n");
    expect(await watching.stop("SIGTERM")).toBe(0);
  });

  test("attaches files a page previews, and saves a page's files", async ({ page, baseURL }) => {
    const cli = await cliDevice(baseURL ?? "");
    const name = clipName();
    const folder = await mkdtemp(path.join(tmpdir(), "copypaste-files-"));
    const notes = path.join(folder, "notes.txt");
    await writeFile(notes, "attached from the terminal");
    expect((await cli.run(["upload", name, notes])).code).toBe(0);

    await page.goto(clipLink(name));
    await expectPreview(page, "notes.txt", "attached from the terminal");
    await attach(page, "page.txt", "attached on the page");

    const saveTo = await mkdtemp(path.join(tmpdir(), "copypaste-saved-"));
    expect(await cli.run(["files", name])).toMatchObject({
      code: 0,
      stdout: expect.stringMatching(
        /^(notes\.txt\t26\npage\.txt\t20\n|page\.txt\t20\nnotes\.txt\t26\n)$/,
      ),
    });
    expect((await cli.run(["download", name, "page.txt", "-o", saveTo])).code).toBe(0);
    expect(await readFile(path.join(saveTo, "page.txt"), "utf8")).toBe("attached on the page");
    const again = await cli.run(["download", name, "page.txt", "-o", saveTo]);
    expect(again).toMatchObject({
      code: EXIT_CODES.usage,
      stderr: expect.stringContaining("--force"),
    });
  });

  test("attaches a file sealed under an encrypted clip's key, which only it opens", async ({
    page,
    baseURL,
  }) => {
    const cli = await cliDevice(baseURL ?? "");
    const name = clipName();
    const passphrase = "correct horse";
    const folder = await mkdtemp(path.join(tmpdir(), "copypaste-files-"));
    const secret = path.join(folder, "secret.txt");
    await writeFile(secret, "sealed bytes");
    expect((await cli.run(["upload", name, secret, "--encrypt"], { passphrase })).code).toBe(0);

    await page.goto(clipLink(name));
    await page.getByRole("textbox", { name: "Passphrase" }).fill(passphrase);
    await page.getByRole("button", { name: "Unlock" }).click();
    await expectPreview(page, "secret.txt", "sealed bytes");

    const saveTo = await mkdtemp(path.join(tmpdir(), "copypaste-saved-"));
    expect((await cli.run(["download", name, "-o", saveTo], { passphrase })).code).toBe(0);
    expect(await readFile(path.join(saveTo, "secret.txt"), "utf8")).toBe("sealed bytes");
  });

  test("reveals a burn-after-read clip only when asked, once", async ({ baseURL }) => {
    const maker = await cliDevice(baseURL ?? "");
    const reader = await cliDevice(baseURL ?? "");
    const name = clipName();
    expect((await maker.run(["put", name, "--burn"], { input: "read me once" })).code).toBe(0);

    const asked = await reader.run(["get", name]);
    expect(asked).toMatchObject({
      code: EXIT_CODES.confirm,
      stderr: expect.stringContaining("--reveal"),
    });
    expect(await reader.run(["get", name, "--reveal"])).toMatchObject({
      code: 0,
      stdout: "read me once",
    });
    expect((await reader.run(["get", name, "--reveal"])).code).toBe(EXIT_CODES.notFound);
  });

  test("tries a passphrase on an encrypted burn-after-read clip before revealing it", async ({
    baseURL,
  }) => {
    const maker = await cliDevice(baseURL ?? "");
    const reader = await cliDevice(baseURL ?? "");
    const name = clipName();
    const passphrase = "correct horse";
    const put = await maker.run(["put", name, "--encrypt", "--burn"], {
      input: "sealed once",
      passphrase,
    });
    expect(put.code).toBe(0);

    const wrong = await reader.run(["get", name, "--reveal"], { passphrase: "wrong" });
    expect(wrong).toMatchObject({
      code: EXIT_CODES.passphrase,
      stderr: "copypaste: Wrong passphrase.\n",
    });
    const right = await reader.run(["get", name, "--reveal"], { passphrase });
    expect(right).toMatchObject({ code: 0, stdout: "sealed once" });
    expect((await reader.run(["get", name, "--reveal"], { passphrase })).code).toBe(
      EXIT_CODES.notFound,
    );
  });

  test("gives out all of an encrypted burn-after-read clip it reveals: text and files", async ({
    baseURL,
  }) => {
    const maker = await cliDevice(baseURL ?? "");
    const reader = await cliDevice(baseURL ?? "");
    const name = clipName();
    const passphrase = "correct horse";
    const put = await maker.run(["put", name, "--encrypt", "--burn"], {
      input: "the text",
      passphrase,
    });
    expect(put.code).toBe(0);
    const at = await mkdtemp(path.join(tmpdir(), "copypaste-files-"));
    await writeFile(path.join(at, "secret.txt"), "sealed bytes");
    const upload = await maker.run(["upload", name, path.join(at, "secret.txt")], { passphrase });
    expect(upload.code).toBe(0);

    const listed = await reader.run(["files", name], { passphrase });
    expect(listed).toMatchObject({ code: EXIT_CODES.refused, stdout: "" });
    const saveTo = await mkdtemp(path.join(tmpdir(), "copypaste-saved-"));
    const shown = await reader.run(["get", name, "--reveal", "-o", saveTo], { passphrase });
    expect(shown).toMatchObject({ code: 0, stdout: "the text" });
    expect(await readFile(path.join(saveTo, "secret.txt"), "utf8")).toBe("sealed bytes");
    expect((await reader.run(["get", name, "--reveal"], { passphrase })).code).toBe(
      EXIT_CODES.notFound,
    );
  });

  test("deletes a clip for everyone once agreed, a burn-after-read one only where it was made", async ({
    baseURL,
  }) => {
    const maker = await cliDevice(baseURL ?? "");
    const other = await cliDevice(baseURL ?? "");
    const shared = clipName();
    expect((await maker.run(["put", shared], { input: "anyone's" })).code).toBe(0);
    expect((await other.run(["rm", shared])).code).toBe(EXIT_CODES.confirm);
    expect(await other.run(["rm", shared, "--yes"])).toMatchObject({
      code: 0,
      stderr: "Deleted.\n",
    });
    expect((await maker.run(["get", shared])).code).toBe(EXIT_CODES.notFound);

    const burning = clipName();
    expect((await maker.run(["put", burning, "--burn"], { input: "mine" })).code).toBe(0);
    expect((await other.run(["rm", burning, "--yes"])).code).toBe(EXIT_CODES.refused);
    expect(await maker.run(["rm", burning, "--yes"])).toMatchObject({
      code: 0,
      stderr: "Deleted.\n",
    });
  });

  test("answers an agent in JSON, asking nothing, with an exit code for each failure", async ({
    page,
    baseURL,
  }) => {
    const agent = await cliDevice(baseURL ?? "");
    const name = clipName();
    const put = await agent.run(["put", name, "--json", "--no-input"], { input: "for agents" });
    expect(put.code).toBe(0);
    expect(JSON.parse(put.stdout)).toEqual({
      slug: name,
      url: `${baseURL}${clipLink(name)}`,
      created: true,
    });

    await page.goto(clipLink(name));
    await attach(page, "data.json", "{}");
    const got = await agent.run(["get", name, "--json"]);
    expect(JSON.parse(got.stdout)).toEqual({
      slug: name,
      url: `${baseURL}${clipLink(name)}`,
      text: "for agents",
      encrypted: false,
      burnAfterRead: false,
      expiresAt: expect.any(String),
      burned: false,
      files: [{ name: "data.json", mime: "text/plain", size: 2 }],
      saved: [],
    });

    const missing = await agent.run(["get", clipName(), "--json"]);
    expect(missing.code).toBe(EXIT_CODES.notFound);
    expect(JSON.parse(missing.stderr)).toEqual({
      error: { kind: "notFound", code: "notFound", message: REFUSAL_WORDS.notFound },
    });
    const usage = await agent.run(["get", "Not A Name", "--json"]);
    expect(usage.code).toBe(EXIT_CODES.usage);
    expect(JSON.parse(usage.stderr)).toMatchObject({ error: { kind: "usage" } });
  });
});

test.describe("the CLI on a site locked by a password", () => {
  const LOCKED = `http://localhost:${LOCKED_PORT}`;
  /** The failure a run said with --json. */
  const failureCode = (stderr: string) =>
    (JSON.parse(stderr) as { error: { code: string } }).error.code;

  test("needs the password once, then works on the pass it keeps", async () => {
    const cli = await cliDevice(LOCKED);
    const name = clipName();

    const none = await cli.run(["put", name, "--json"], { input: "locked words" });
    expect([none.code, failureCode(none.stderr)]).toEqual([EXIT_CODES.refused, "siteLocked"]);
    const wrong = await cli.run(["put", name, "--json"], {
      input: "locked words",
      env: { [SITE_PASSWORD_ENV]: "not the password" },
    });
    expect([wrong.code, failureCode(wrong.stderr)]).toEqual([
      EXIT_CODES.refused,
      "sitePasswordWrong",
    ]);

    const put = await cli.run(["put", name], {
      input: "locked words",
      env: { [SITE_PASSWORD_ENV]: LOCKED_SITE_PASSWORD },
    });
    expect(put).toMatchObject({ code: 0, stdout: `${LOCKED}${clipLink(name)}\n` });
    // No password given now: the pass the put kept opens the site.
    expect(await cli.run(["get", name])).toMatchObject({ code: 0, stdout: "locked words" });
  });
});

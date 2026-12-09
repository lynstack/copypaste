import { mkdtempSync } from "node:fs";
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type * as ClipKeys from "@copypaste/crypto/clip-keys";
import { CLIP_NAME_HEADER } from "@copypaste/protocol/api";
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { memoryOwnerTokens, setupTestSite } from "@copypaste/server/test-site";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CliError, EXIT_CODES } from "./cli-error.ts";
import { anyTarget, clipTarget, holderUrl } from "./clip-target.ts";
import { MAX_FRESH_NAMES } from "./commands/put.ts";
import { NO_CLIPBOARD } from "./desktop.ts";
import { uploadFiles } from "./files.ts";
import { HELP_WIDTH } from "./help.ts";
import { PASSPHRASE_ENV, SHORT_PASSPHRASE } from "./passphrase.ts";
import { COMMAND_NAMES, runCli } from "./program.ts";
import { qrCode } from "./qr.ts";
import { printable } from "./terminal.ts";
import {
  attachAs,
  CLIP_ROUTE,
  cliOnSite,
  FILES_ROUTE,
  elsewhere,
  PLAIN,
  seedClip,
  SLUG,
  wholeClip,
} from "./test/cli-site.ts";
import { ioDouble, STDIN_READ } from "./test/io-double.ts";
import { RUN_SITE, runOnSite } from "./test/run-on-site.ts";
import { CLI_VERSION } from "./version.ts";
import { createClip } from "./writes.ts";

vi.mock("@copypaste/crypto/clip-keys", async (importOriginal) => {
  const real = await importOriginal<typeof ClipKeys>();
  const { fastSlotKeys } = await import("./test/fast-keys.ts");
  return { ...real, passphraseSlotKeys: fastSlotKeys(real.passphraseSlotKeys) };
});

const { site, failNext, onNext, refusal, sent, stored } = setupTestSite();

/** The requests the device under test sent, the site's settings left out. */
const sentToClip = () => sent().filter((r) => r !== "GET /api/settings");
/** The bodies of the requests the site took, in order. */
const bodies = () => site.requests.map((r) => r.body);

describe("clipTarget", () => {
  const env = { COPYPASTE_URL: "https://env.example" };

  it("takes a bare name on the site the option or the environment names", () => {
    expect(clipTarget("my-clip", undefined, env)).toEqual({
      server: "https://env.example",
      slug: "my-clip",
      secret: null,
    });
    expect(clipTarget("my-clip", "https://option.example", env).server).toBe(
      "https://option.example",
    );
  });

  it("takes the site and the name from a clip's link, unless the option names the site", () => {
    expect(clipTarget("https://copy.example/clip#My-Clip", undefined, {})).toEqual({
      server: "https://copy.example",
      slug: "my-clip",
      secret: null,
    });
    expect(
      clipTarget("https://copy.example/clip#my-clip", "https://option.example", {}).server,
    ).toBe("https://option.example");
  });

  it.each([
    ["https://copy.example/clip#My-Clip", "https://copy.example"],
    ["https://copy.example/tools/paste/clip?lang=vi#my-clip", "https://copy.example/tools/paste"],
  ])("keeps the path a site is mounted at as part of the site: %s", (link, server) => {
    expect(clipTarget(link, undefined, {})).toEqual({ server, slug: "my-clip", secret: null });
  });

  it("takes the secret a secret link carries after the name, as written", () => {
    const secret = "AbC_-9xyzXYZ0123456789";
    expect(clipTarget(`https://copy.example/clip#My-Clip.k1${secret}`, undefined, {})).toEqual({
      server: "https://copy.example",
      slug: "my-clip",
      secret,
    });
  });

  it.each(["My Clip", "-dash", "a/b", "a.b"])("refuses the name %j", (name) => {
    expect(() => clipTarget(name, undefined, env)).toThrow(
      expect.objectContaining({ kind: "usage" }),
    );
  });

  it.each([
    "https://copy.example/",
    "https://copy.example/paste/",
    "https://copy.example/a_b",
    "https://copy.example/my-clip",
    "https://copy.example/paste/my-clip#my-clip",
    "https://copy.example/clip",
    "https://copy.example/clip#my-clip.",
  ])("refuses the link %j", (link) => {
    expect(() => clipTarget(link, undefined, env)).toThrow(
      expect.objectContaining({
        kind: "usage",
        message: `No clip name in ${link}: a clip's link ends in /clip#<name>.`,
      }),
    );
  });
});

it("says a link with a key cut short is incomplete", () => {
  const link = "https://copy.example/clip#my-clip.k1abc";
  expect(() => clipTarget(link, undefined, {})).toThrow(
    expect.objectContaining({
      kind: "usage",
      message: `${link} is cut short: the key at its end is incomplete. Copy the whole link.`,
    }),
  );
});

it("names a write-only link's kind, and refuses it where a clip's name is needed", () => {
  const link = "https://copy.example/clip#.w1AbC_-9xyzXYZ0123456789";
  expect(() => clipTarget(link, undefined, {})).toThrow(
    expect.objectContaining({
      kind: "usage",
      message: "That is a write-only link: only copypaste send sends by it.",
    }),
  );
  expect(anyTarget(link, undefined, {})).toEqual({
    form: "holder",
    server: "https://copy.example",
    kind: "write",
    secret: "AbC_-9xyzXYZ0123456789",
    encrypted: false,
  });
});

it("says only get reads a read-only link, which names its site and secret alone", () => {
  const link = "https://copy.example/paste/clip#.r1AbC_-9xyzXYZ0123456789";
  expect(() => clipTarget(link, undefined, {})).toThrow(
    expect.objectContaining({
      kind: "usage",
      message: "That is a read-only link: only copypaste get reads it.",
    }),
  );
  expect(anyTarget(link, undefined, {})).toEqual({
    form: "holder",
    server: "https://copy.example/paste",
    kind: "read",
    secret: "AbC_-9xyzXYZ0123456789",
    encrypted: false,
  });
  expect(anyTarget(link, "https://option.example", {}).server).toBe("https://option.example");
  expect(anyTarget("my-clip", "https://option.example", {})).toEqual({
    form: "named",
    server: "https://option.example",
    slug: "my-clip",
    secret: null,
  });
});

it.each(["read", "write"] as const)(
  "reads that a %s-only link says its clip is encrypted, and prints the link as given",
  (kind) => {
    const part = { read: "r1", write: "w1" }[kind];
    const link = `https://copy.example/clip#.${part}AbC_-9xyzXYZ0123456789.e1`;
    const target = anyTarget(link, undefined, {});
    expect(target).toEqual({
      form: "holder",
      server: "https://copy.example",
      kind,
      secret: "AbC_-9xyzXYZ0123456789",
      encrypted: true,
    });
    if (target.form !== "holder") throw new Error("Not a holder's link");
    expect(holderUrl(target)).toBe(link);
  },
);

it("says a link with a part it can't read needs a newer version, never that it has no name", () => {
  const link = "https://copy.example/clip#my-clip.w1abc";
  expect(() => clipTarget(link, undefined, {})).toThrow(
    expect.objectContaining({
      kind: "usage",
      message: `${link} needs a newer version of copypaste: update it to open this link.`,
    }),
  );
});

describe("runCli", () => {
  const SITE = RUN_SITE;
  /** The owner tokens of the device every run of a test is on, as the CLI's file keeps them. */
  let ownerTokens = memoryOwnerTokens();
  beforeEach(() => {
    ownerTokens = memoryOwnerTokens();
  });

  /** Runs the CLI on `args`, on the test site, on the io the CLI hands each command. */
  const run = (args: string[], io = ioDouble()) => runOnSite(args, { io, ownerTokens });

  /** The slug the request `req` names, in its header as the CLI sends it. */
  const slugOf = (req: Request) => decodeURIComponent(req.headers.get(CLIP_NAME_HEADER) ?? "");

  it("writes a clip's text as it is, and as JSON with --json", async () => {
    await seedClip("hello");
    expect(await run(["get", SLUG])).toMatchObject({ code: 0, stdout: "hello", stderr: "" });
    const json = await run(["get", SLUG, "--json"]);
    const { expiresAt } = await wholeClip(elsewhere());
    expect(JSON.parse(json.stdout)).toEqual({
      slug: SLUG,
      url: `${SITE}/clip#${SLUG}`,
      text: "hello",
      encrypted: false,
      burnAfterRead: false,
      expiresAt,
      burned: false,
      files: [],
      saved: [],
    });
  });

  it("writes the link of a clip it put text in, and what it did as JSON", async () => {
    const made = await run(["put", "new-clip"], ioDouble({ stdin: "words" }));
    expect(made).toMatchObject({ code: 0, stdout: `${SITE}/clip#new-clip\n` });
    await seedClip("hello");
    const json = await run(["put", SLUG, "--json"], ioDouble({ stdin: "words" }));
    expect(JSON.parse(json.stdout)).toEqual({
      slug: SLUG,
      url: `${SITE}/clip#${SLUG}`,
      created: false,
    });
  });

  it.each([
    ["put", "new-clip"],
    ["put", undefined],
    ["append", SLUG],
  ])("%s sends nothing from input that isn't text a clip can hold", async (command, clip) => {
    await seedClip("hello");
    const before = sentToClip().length;
    const args = clip === undefined ? [command] : [command, clip];
    const done = await run(args, ioDouble({ stdin: Uint8Array.from([0x61, 0x00]) }));
    expect(done).toMatchObject({ code: EXIT_CODES.usage, stdout: "" });
    expect(done.stderr).toMatch(/^copypaste: Standard input isn't text a clip can hold\./);
    expect(
      sentToClip()
        .slice(before)
        .filter((r) => !r.startsWith("GET ")),
    ).toEqual([]);
    expect((await wholeClip(elsewhere())).content).toBe("hello");
  });

  it.each(["put", "append", "upload"])(
    "%s says the new clip's settings changed nothing on a clip that exists",
    async (command) => {
      await seedClip("hello");
      const at = await mkdtemp(path.join(tmpdir(), "copypaste-cmd-"));
      await writeFile(path.join(at, "a.txt"), "aa");
      const input = command === "upload" ? [path.join(at, "a.txt")] : [];
      const done = await run([command, SLUG, ...input, "--burn"], ioDouble({ stdin: "w" }));
      expect(done.code).toBe(0);
      expect(done.stderr.split("\n").at(-2)).toBe(
        "The clip exists, so --encrypt, --secret-link, --burn and --expires changed nothing.",
      );
      expect((await stored(SLUG))?.burn_after_read).toBe(false);
    },
  );

  it("says nothing of the new clip's settings on a clip it made", async () => {
    const at = await mkdtemp(path.join(tmpdir(), "copypaste-cmd-"));
    await writeFile(path.join(at, "a.txt"), "aa");
    const done = await run(["upload", "new-clip", path.join(at, "a.txt"), "--burn", "--json"]);
    expect(done.stderr).toBe("Attached a.txt\n");
    expect(JSON.parse(done.stdout)).toEqual({
      slug: "new-clip",
      url: `${SITE}/clip#new-clip`,
      attached: ["a.txt"],
      created: true,
    });
    expect((await stored("new-clip"))?.burn_after_read).toBe(true);
  });

  it("asks nothing with --no-input, even at a terminal", async () => {
    await seedClip("hello");
    const io = ioDouble({ interactive: true, answers: ["y"] });
    const removed = await run(["rm", SLUG, "--no-input"], io);
    expect(removed).toMatchObject({ code: EXIT_CODES.confirm, asked: [] });
    expect(await stored(SLUG)).not.toBeNull();
  });

  it("ends with the failure's exit code, said in words or as JSON", async () => {
    const words = await run(["get", SLUG]);
    expect(words).toMatchObject({
      code: EXIT_CODES.notFound,
      stdout: "",
      stderr: "copypaste: No clip by that name: it expired, was deleted, or never existed.\n",
    });
    const json = await run(["get", SLUG, "--json"]);
    expect(JSON.parse(json.stderr)).toEqual({
      error: {
        kind: "notFound",
        code: "notFound",
        message: "No clip by that name: it expired, was deleted, or never existed.",
      },
    });
  });

  it("tells a script which files an upload attached before it failed", async () => {
    await seedClip("hello");
    const at = await mkdtemp(path.join(tmpdir(), "copypaste-cmd-"));
    await writeFile(path.join(at, "a.txt"), "aa");
    await writeFile(path.join(at, "b.txt"), "bb");
    onNext("POST", FILES_ROUTE, async () => {}); // the first goes through
    failNext("POST", FILES_ROUTE, refusal("filesFull"));
    const upload = await run([
      "upload",
      SLUG,
      path.join(at, "a.txt"),
      path.join(at, "b.txt"),
      "--json",
    ]);
    expect(upload.code).toBe(EXIT_CODES.refused);
    expect(JSON.parse(upload.stdout)).toEqual({
      slug: SLUG,
      url: `${SITE}/clip#${SLUG}`,
      attached: ["a.txt"],
    });
    expect(JSON.parse(upload.stderr.split("\n").at(-2) ?? "")).toMatchObject({
      error: { kind: "refused", code: "filesFull" },
    });
  });

  it("writes no result when an upload attached nothing before it failed", async () => {
    await seedClip("hello");
    const at = await mkdtemp(path.join(tmpdir(), "copypaste-cmd-"));
    await writeFile(path.join(at, "a.txt"), "aa");
    failNext("POST", FILES_ROUTE, refusal("filesFull"));
    const upload = await run(["upload", SLUG, path.join(at, "a.txt"), "--json"]);
    expect(upload).toMatchObject({ code: EXIT_CODES.refused, stdout: "" });
  });

  it("ends a usage error with its code, and help with 0", async () => {
    expect((await run(["get"])).code).toBe(EXIT_CODES.usage);
    expect((await run(["nope"])).code).toBe(EXIT_CODES.usage);
    expect((await run(["put", "x", "--expires", "2w"])).code).toBe(EXIT_CODES.usage);
    const help = await run(["--help"]);
    expect(help.code).toBe(0);
    expect(help.stdout).toContain(
      "Exit codes:\n  0 done, 1 failed, 2 usage, 3 notFound, 4 passphrase,",
    );
    expect(help.stdout).toContain(" 7 offline, 130 cancelled, 143 stopped\n");
    expect(sent()).toEqual([]);
  });

  it("runs each command on the clip, writing what it did as JSON", async () => {
    await seedClip("hello");
    const append = await run(["append", SLUG, "--json"], ioDouble({ stdin: "!" }));
    expect(JSON.parse(append.stdout)).toEqual({
      slug: SLUG,
      url: `${SITE}/clip#${SLUG}`,
      created: false,
    });

    const at = await mkdtemp(path.join(tmpdir(), "copypaste-cmd-"));
    await writeFile(path.join(at, "a.txt"), "aa");
    const upload = await run(["upload", SLUG, path.join(at, "a.txt"), "--json"]);
    expect(JSON.parse(upload.stdout)).toEqual({
      slug: SLUG,
      url: `${SITE}/clip#${SLUG}`,
      attached: ["a.txt"],
      created: false,
    });
    const files = await run(["files", SLUG]);
    expect(files.stdout).toBe("a.txt\t2\n");
    const listed = await run(["files", SLUG, "--json"]);
    expect(JSON.parse(listed.stdout)).toEqual({
      slug: SLUG,
      files: [{ name: "a.txt", mime: "text/plain", size: 2 }],
    });
    const to = await mkdtemp(path.join(tmpdir(), "copypaste-cmd-"));
    const download = await run(["download", SLUG, "-o", to, "--json"]);
    expect(JSON.parse(download.stdout)).toEqual({ slug: SLUG, saved: [path.join(to, "a.txt")] });
    expect(await readFile(path.join(to, "a.txt"), "utf8")).toBe("aa");

    const removed = await run(["rm", SLUG, "--yes"]);
    expect(removed).toMatchObject({ code: 0, stdout: "", stderr: "Deleted.\n" });
    expect(await stored(SLUG)).toBeNull();
    await seedClip("again");
    const json = await run(["rm", SLUG, "--yes", "--json"]);
    expect(JSON.parse(json.stdout)).toEqual({ slug: SLUG, deleted: true });
    expect(await stored(SLUG)).toBeNull();
  });

  it("makes a clip under a fresh name when given none, until one is free", async () => {
    onNext("PUT", CLIP_ROUTE, (req) => createClip(elsewhere(), slugOf(req), "theirs", PLAIN));
    const put = await run(["put", "--json"], ioDouble({ stdin: "words" }));
    const { slug } = JSON.parse(put.stdout) as { slug: string };
    expect(slug).toMatch(/^[a-z]+-[a-z]+-[a-z]+-[a-z]+-\d{4}$/);
    expect(sentToClip().filter((r) => r === `PUT ${CLIP_ROUTE}`)).toHaveLength(2);
    expect((await stored(slug))?.content).toBe("words");
  });

  it("asks the site's limits once however many fresh names it tries", async () => {
    onNext("PUT", CLIP_ROUTE, (req) => createClip(elsewhere(), slugOf(req), "theirs", PLAIN));
    const put = await run(["put", "--expires", "2h", "--json"], ioDouble({ stdin: "words" }));
    const { slug, url } = JSON.parse(put.stdout) as { slug: string; url: string };
    expect(url).toBe(`${SITE}/clip#${slug}`);
    expect(sentToClip().filter((r) => r === `PUT ${CLIP_ROUTE}`)).toHaveLength(2);
    expect(sent().filter((r) => r === "GET /api/settings")).toHaveLength(1);
    expect((await stored(slug))?.content).toBe("words");
  });

  it.each([
    [
      "put",
      "is a file, not a clip's name. Name the clip first: copypaste put <clip> NOTES, " +
        "or for a new clip: copypaste put < NOTES.",
    ],
    ["append", "is a file, not a clip's name. Name the clip first: copypaste append <clip> NOTES."],
  ])("says how to %s a file given in place of the clip's name", async (command, words) => {
    const at = path.join(await mkdtemp(path.join(tmpdir(), "copypaste-cmd-")), "notes.md");
    await writeFile(at, "words");
    const done = await run([command, at], ioDouble({ stdin: "never read" }));
    expect(done).toMatchObject({ code: EXIT_CODES.usage, stdout: "", asked: [] });
    expect(done.stderr).toBe(`copypaste: ${at} ${words.replaceAll("NOTES", at)}\n`);
    expect(sent()).toEqual([]);
  });

  it("says a name it can't use as such when no file has that name", async () => {
    const done = await run(["put", "notes.md"], ioDouble({ stdin: "never read" }));
    expect(done.code).toBe(EXIT_CODES.usage);
    expect(done.stderr).toMatch(/^copypaste: A clip name is up to 64 lowercase letters/);
  });

  it(`gives up once each of ${MAX_FRESH_NAMES} fresh names is taken`, async () => {
    for (let i = 0; i < MAX_FRESH_NAMES; i++) {
      onNext("PUT", CLIP_ROUTE, (req) => createClip(elsewhere(), slugOf(req), "theirs", PLAIN));
    }
    expect((await run(["put"], ioDouble({ stdin: "w" }))).code).toBe(EXIT_CODES.failed);
    expect(sentToClip().filter((r) => r === `PUT ${CLIP_ROUTE}`)).toHaveLength(MAX_FRESH_NAMES);
  });

  it("reveals a burn-after-read clip when asked to", async () => {
    await seedClip("once", { burnAfterRead: true });
    expect(await run(["get", SLUG, "--reveal"])).toMatchObject({ code: 0, stdout: "once" });
    expect(await stored(SLUG)).toBeNull();
  });

  it("watches until stopped", async () => {
    await seedClip("hello");
    expect(await run(["watch", SLUG])).toMatchObject({ code: 0, stdout: "hello\n" });
  });

  it("tries the passphrase on a sealed clip's slot, revealing nothing when it is wrong", async () => {
    await seedClip("only once", { by: elsewhere("right"), encrypt: true, burnAfterRead: true });
    const wrong = await run(
      ["get", SLUG, "--reveal"],
      ioDouble({ env: { [PASSPHRASE_ENV]: "wrong" } }),
    );
    expect(wrong).toMatchObject({
      code: EXIT_CODES.passphrase,
      stderr: "copypaste: Wrong passphrase.\n",
    });
    expect(sentToClip()).toEqual([`GET ${CLIP_ROUTE}`]);
    expect(await stored(SLUG)).not.toBeNull();

    const right = await run(
      ["get", SLUG, "--reveal"],
      ioDouble({ env: { [PASSPHRASE_ENV]: "right" } }),
    );
    expect(right).toMatchObject({ code: 0, stdout: "only once" });
    expect(await stored(SLUG)).toBeNull();
  });

  describe("at a secret link", () => {
    const SECRET = "AbC_-9xyzXYZ0123456789";
    const OTHER_SECRET = "zzzzzzzzzzzzzzzzzzzzzz";
    const linkWith = (secret: string) => `${SITE}/clip#${SLUG}.k1${secret}`;

    it("put --secret-link makes the clip under a link's key, asking nothing, and prints its full link", async () => {
      const io = ioDouble({ interactive: true, stdin: "words" });
      const made = await run(["put", SLUG, "--secret-link"], io);
      expect(made.code).toBe(0);
      const link = made.stdout.trim();
      expect(link).toMatch(new RegExp(`^${SITE}/clip#${SLUG}\\.k1[\\w-]{22}$`));
      expect(io.written.asked).toEqual([STDIN_READ]);
      // Another device, holding no key, gets its locked form: its slots, no text.
      const { clip: locked } = await elsewhere().api.get(SLUG);
      expect(locked).toMatchObject({ locked: true, keySlots: expect.any(Array) });
      expect("keySlots" in locked && locked.keySlots.map(({ kind }) => kind)).toEqual(["link"]);
      expect(JSON.stringify(bodies())).not.toContain(link.slice(link.indexOf(".k1") + 3));
      expect(await run(["get", link])).toMatchObject({ code: 0, stdout: "words" });
    });

    it("put --secret-link on a new name prints the new clip's full link", async () => {
      const made = await run(["put", "--secret-link"], ioDouble({ stdin: "words" }));
      expect(made.stdout).toMatch(new RegExp(`^${SITE}/clip#[a-z0-9-]+\\.k1[\\w-]{22}\\n$`));
      expect(await run(["get", made.stdout.trim()])).toMatchObject({ code: 0, stdout: "words" });
    });

    it.each([
      ["no key", `${SITE}/clip#${SLUG}`, "This clip opens only with its full link."],
      ["another key", linkWith(OTHER_SECRET), "This link's key doesn't open this clip."],
    ])("says a link with %s can't open the clip, asking nothing", async (_c, link, why) => {
      await seedClip("secret words", { linkSecret: SECRET });
      const io = ioDouble({ interactive: true });
      expect(await run(["get", link], io)).toMatchObject({
        code: EXIT_CODES.passphrase,
        stdout: "",
        stderr: `copypaste: ${why}\n`,
      });
      expect(io.written.asked).toEqual([]);
    });

    it("reveals a sealed clip with its link's key, burning nothing under another", async () => {
      await seedClip("only once", { linkSecret: SECRET, burnAfterRead: true });
      const wrong = await run(["get", linkWith(OTHER_SECRET), "--reveal"]);
      expect(wrong).toMatchObject({
        code: EXIT_CODES.passphrase,
        stderr: "copypaste: This link's key doesn't open this clip.\n",
      });
      expect(sentToClip()).toEqual([`GET ${CLIP_ROUTE}`]);
      expect(await stored(SLUG)).not.toBeNull();
      const right = await run(["get", linkWith(SECRET), "--reveal"]);
      expect(right).toMatchObject({ code: 0, stdout: "only once" });
      expect(await stored(SLUG)).toBeNull();
    });

    it("refuses to put text in the clip at its link without its key, before reading the text", async () => {
      await seedClip("first", { linkSecret: SECRET });
      const io = ioDouble({ interactive: true, stdin: "second" });
      expect(await run(["put", SLUG], io)).toMatchObject({
        code: EXIT_CODES.passphrase,
        stderr: "copypaste: This clip opens only with its full link.\n",
      });
      expect(io.written.asked).toEqual([]);
    });

    it("puts text in the clip at its full link, asking no passphrase, under its key", async () => {
      await seedClip("first", { linkSecret: SECRET });
      const io = ioDouble({ interactive: true, stdin: "second" });
      expect((await run(["put", linkWith(SECRET)], io)).code).toBe(0);
      expect(io.written.asked).toEqual([STDIN_READ]);
      expect(await run(["get", linkWith(SECRET)])).toMatchObject({ code: 0, stdout: "second" });
    });
  });

  it("has the passphrase before reading text from the terminal, and once for any names tried", async () => {
    await seedClip("x", { by: elsewhere("p"), encrypt: true });
    const io = ioDouble({ interactive: true, answers: ["p"], stdin: "words" });
    expect((await run(["put", SLUG], io)).code).toBe(0);
    expect(io.written.asked).toEqual(["Passphrase: ", STDIN_READ]);

    onNext("PUT", CLIP_ROUTE, (req) => createClip(elsewhere(), slugOf(req), "theirs", PLAIN));
    const asked = ioDouble({ interactive: true, answers: ["p", "p"], stdin: "words" });
    expect((await run(["put", "--encrypt"], asked)).code).toBe(0);
    expect(asked.written.asked).toEqual(["New passphrase: ", "Repeat it: ", STDIN_READ]);
  });

  it("says once that the clip it made is under a short passphrase, whatever names it tried", async () => {
    // A clip that exists is made under no passphrase of this command's: nothing is said of it.
    await seedClip("x", { by: elsewhere("p"), encrypt: true });
    const existing = ioDouble({ interactive: true, answers: ["p"], stdin: "words" });
    expect((await run(["put", SLUG], existing)).code).toBe(0);
    expect(existing.written.stderr).not.toContain(SHORT_PASSPHRASE);

    onNext("PUT", CLIP_ROUTE, (req) => createClip(elsewhere(), slugOf(req), "theirs", PLAIN));
    const short = ioDouble({ interactive: true, answers: ["p", "p"], stdin: "words" });
    expect((await run(["put", "--encrypt"], short)).code).toBe(0);
    expect(short.written.stderr.split(SHORT_PASSPHRASE)).toHaveLength(2);

    const long = ioDouble({ env: { [PASSPHRASE_ENV]: "fifteen-letters" }, stdin: "words" });
    expect((await run(["put", "--encrypt"], long)).code).toBe(0);
    expect(long.written.stderr).not.toContain(SHORT_PASSPHRASE);
  });

  it("reaches the site before reading text for a new name: a locked site's password comes first", async () => {
    const io = ioDouble({ stdin: "words" });
    const reached = "(site reached)";
    const code = await runCli(["node", "copypaste", "--server", SITE, "put"], io.io, {
      connect(_server, asking) {
        const cli = cliOnSite(asking, undefined, ownerTokens);
        const limits = () => (io.written.asked.push(reached), cli.limits());
        return { ...cli, limits };
      },
      liveSync: async () => null,
      stopSignal: () => AbortSignal.abort(),
    });
    expect(code).toBe(0);
    expect(io.written.asked.slice(0, 2)).toEqual([reached, STDIN_READ]);
  });

  it("refuses too long a text for a new name before sending it", async () => {
    const long = ioDouble({ stdin: "a".repeat(TEST_SITE_LIMITS.maxTextBytes + 1) });
    expect((await run(["put"], long)).code).toBe(EXIT_CODES.refused);
    expect(sentToClip()).toEqual([]);
  });

  it("says a usage error as JSON with --json, a malformed link one too", async () => {
    const missing = await run(["get", "--json"]);
    expect(missing.code).toBe(EXIT_CODES.usage);
    expect(JSON.parse(missing.stderr)).toEqual({
      error: {
        kind: "usage",
        code: "commander.missingArgument",
        message: "missing required argument 'clip'",
      },
    });
    const malformed = await run(["get", "https://copy.example/%zz", "--json"]);
    expect(malformed.code).toBe(EXIT_CODES.usage);
    expect(JSON.parse(malformed.stderr)).toMatchObject({ error: { kind: "usage" } });
  });

  it("refuses to write to a sealed clip before reading any text", async () => {
    await seedClip("theirs", { burnAfterRead: true });
    const io = ioDouble({ interactive: true, stdin: "typed for nothing" });
    expect((await run(["append", SLUG], io)).code).toBe(EXIT_CODES.refused);
    expect(io.written.asked).toEqual([]);
  });

  it("shows a file's name without its control characters", async () => {
    await seedClip("");
    await attachAs("evil\u001b[2J.txt", { text: "aa" });
    expect((await run(["files", SLUG])).stdout).toBe("evil?[2J.txt\t2\n");
    site.stored.clear();
    const to = await mkdtemp(path.join(tmpdir(), "copypaste-cmd-"));
    const failed = await run(["download", SLUG, "-o", to]);
    expect(failed.stderr).toBe("copypaste: Couldn't download evil?[2J.txt (error 404).\n");
  });

  it("ends a question stopped with Ctrl-C as the shell would", async () => {
    await seedClip("hello");
    const io = ioDouble({ interactive: true });
    io.io.confirm = () => Promise.reject(new CliError("cancelled", "Cancelled."));
    expect((await run(["rm", SLUG], io)).code).toBe(130);
    expect(await stored(SLUG)).not.toBeNull();
  });

  describe("revealing a burn-after-read clip, which deletes it", () => {
    /**
     * A clip holding "once" and the files `files`, made on another device, so sealed to this one,
     * unless `burnAfterRead` is false.
     */
    async function burning(files: Record<string, string>, burnAfterRead = true) {
      const by = elsewhere();
      await createClip(by, SLUG, "once", { ...PLAIN, burnAfterRead });
      for (const [name, text] of Object.entries(files)) await attachAs(name, { by, text });
      return by;
    }
    const outputFolder = () => mkdtemp(path.join(tmpdir(), "copypaste-out-"));

    const SAVING_EVERY_FILE = "The clip is deleted as it is shown: saving every file.\n";
    it.each([
      ["get", ["get", SLUG, "--reveal"], ""],
      ["download", ["download", SLUG, "--reveal"], ""],
      ["download naming one file", ["download", SLUG, "a.txt", "--reveal"], SAVING_EVERY_FILE],
    ])("writes the text and saves every file: %s", async (_, args, note) => {
      await burning({ "a.txt": "aa", "b.txt": "bb" });
      const to = await outputFolder();
      const shown = await run([...args, "-o", to]);
      expect(shown).toMatchObject({
        code: 0,
        stdout: "once",
        stderr: `${note}Saved ${path.join(to, "a.txt")}\nSaved ${path.join(to, "b.txt")}\n`,
      });
      expect(await readFile(path.join(to, "a.txt"), "utf8")).toBe("aa");
      expect(await readFile(path.join(to, "b.txt"), "utf8")).toBe("bb");
      expect(await stored(SLUG)).toBeNull();
    });

    it("writes the text before fetching any file, which a stop could cut short", async () => {
      await burning({ "a.txt": "aa" });
      const io = ioDouble();
      const siteFetch = globalThis.fetch;
      const shownAtFetch: string[] = [];
      vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input).startsWith("https://store.test/")) shownAtFetch.push(io.written.stdout);
        return siteFetch(input, init);
      });
      await run(["get", SLUG, "--reveal", "-o", await outputFolder()], io);
      expect(shownAtFetch).toEqual(["once"]);
    });

    it("writes the text of a clip with no files, which download can't then refuse", async () => {
      await burning({});
      const to = await outputFolder();
      expect(await run(["download", SLUG, "--reveal", "-o", to])).toMatchObject({
        code: 0,
        stdout: "once",
        stderr: "",
      });
      expect(await readdir(to)).toEqual([]);
      expect(await stored(SLUG)).toBeNull();
    });

    it.each(["get", "download"])(
      "says it burned, and every file saved, as JSON: %s",
      async (command) => {
        await burning({ "a.txt": "aa" });
        const { expires_at: expiresAt } = (await stored(SLUG)) ?? {};
        const to = await outputFolder();
        const json = await run([command, SLUG, "--reveal", "-o", to, "--json"]);
        expect(JSON.parse(json.stdout)).toEqual({
          slug: SLUG,
          url: `${SITE}/clip#${SLUG}`,
          text: "once",
          encrypted: false,
          burnAfterRead: true,
          expiresAt,
          burned: true,
          files: [{ name: "a.txt", mime: "text/plain", size: 2 }],
          saved: [path.join(to, "a.txt")],
        });
      },
    );

    it("saves a file beside one of its name, never over it, unless --force", async () => {
      const to = await outputFolder();
      await writeFile(path.join(to, "a.txt"), "mine");
      await burning({ "a.txt": "aa" });
      const kept = await run(["get", SLUG, "--reveal", "-o", to]);
      expect(kept.code).toBe(0);
      expect(await readFile(path.join(to, "a.txt"), "utf8")).toBe("mine");
      expect(await readFile(path.join(to, "a (1).txt"), "utf8")).toBe("aa");

      await burning({ "a.txt": "new" });
      await run(["get", SLUG, "--reveal", "--force", "-o", to]);
      expect(await readFile(path.join(to, "a.txt"), "utf8")).toBe("new");
    });

    it("saves the files it can, then fails naming the ones it couldn't", async () => {
      await burning({ "a.txt": "aa", "b.txt": "bb", "c.txt": "cc" });
      // The files' own keys, not their uploads', which a confirmation copied them from.
      const [a, , c] = [...site.stored.keys()].filter((key) => !key.endsWith(".upload"));
      for (const key of [a, c]) if (key) site.stored.delete(key);
      const to = await outputFolder();
      const shown = await run(["get", SLUG, "--reveal", "-o", to]);
      expect(shown).toMatchObject({
        code: EXIT_CODES.failed,
        stdout: "once",
        stderr:
          `Couldn't save a.txt: Couldn't download a.txt (error 404).\n` +
          `Saved ${path.join(to, "b.txt")}\n` +
          `Couldn't save c.txt: Couldn't download c.txt (error 404).\n` +
          "copypaste: The clip was deleted when shown, and 2 of its files weren't saved: " +
          "a.txt, c.txt.\n",
      });
      expect(await readdir(to)).toEqual(["b.txt"]);

      await burning({ "a.txt": "aa" });
      site.stored.clear();
      expect((await run(["get", SLUG, "--reveal", "-o", to])).stderr).toContain(
        "copypaste: The clip was deleted when shown, and 1 of its files wasn't saved: a.txt.\n",
      );
    });

    it("names a file by its id when its name won't open, and saves the rest", async () => {
      const by = elsewhere("right");
      const made = await createClip(by, SLUG, "once", {
        ...PLAIN,
        encrypt: true,
        burnAfterRead: true,
      });
      const { keyId } = await wholeClip(by);
      const { file: broken } = await attachAs("not sealed under this key", { by, keyId });
      const at = await mkdtemp(path.join(tmpdir(), "copypaste-burn-"));
      await writeFile(path.join(at, "s.txt"), "secret");
      await uploadFiles(by, SLUG, [path.join(at, "s.txt")], PLAIN);
      expect(made?.key).not.toBeNull();
      const to = await outputFolder();
      const reader = ioDouble({ env: { [PASSPHRASE_ENV]: "right" } });
      const shown = await run(["get", SLUG, "--reveal", "-o", to], reader);
      expect(shown).toMatchObject({
        code: EXIT_CODES.failed,
        stdout: "once",
        stderr:
          `Couldn't save ${broken.id}: Wrong passphrase.\n` +
          `Saved ${path.join(to, "s.txt")}\n` +
          `copypaste: The clip was deleted when shown, and 1 of its files wasn't saved: ${broken.id}.\n`,
      });
    });

    it("finds no free name once every name beside a file's is taken", async () => {
      const to = await outputFolder();
      await writeFile(path.join(to, "a.txt"), "mine");
      for (let i = 1; i < 100; i++) await writeFile(path.join(to, `a (${i}).txt`), "mine");
      await burning({ "a.txt": "aa" });
      const shown = await run(["get", SLUG, "--reveal", "-o", to]);
      expect(shown).toMatchObject({
        code: EXIT_CODES.failed,
        stderr: expect.stringContaining(`Couldn't save a.txt: No free name for a.txt in ${to}.\n`),
      });
      expect(await readdir(to)).toHaveLength(100);
    });

    it.each(["get", "download"])("reveals nothing unless agreed: %s", async (command) => {
      await burning({ "a.txt": "aa" });
      const to = await outputFolder();
      expect(await run([command, SLUG, "-o", to])).toMatchObject({
        code: EXIT_CODES.confirm,
        stdout: "",
      });
      expect(await stored(SLUG)).not.toBeNull();
      expect(await readdir(to)).toEqual([]);
    });

    it("opens an encrypted clip's files under its passphrase", async () => {
      const by = elsewhere("right");
      await createClip(by, SLUG, "once", { ...PLAIN, encrypt: true, burnAfterRead: true });
      const at = await mkdtemp(path.join(tmpdir(), "copypaste-burn-"));
      await writeFile(path.join(at, "s.txt"), "secret");
      await uploadFiles(by, SLUG, [path.join(at, "s.txt")], PLAIN);
      const to = await outputFolder();
      const reader = ioDouble({ env: { [PASSPHRASE_ENV]: "right" } });
      const shown = await run(["get", SLUG, "--reveal", "-o", to], reader);
      expect(shown).toMatchObject({ code: 0, stdout: "once" });
      expect(await readFile(path.join(to, "s.txt"), "utf8")).toBe("secret");
    });

    it("makes a missing folder before revealing, and saves every file into it", async () => {
      await burning({ "a.txt": "aa" });
      const missing = path.join(await outputFolder(), "missing", "deeper");
      const shown = await run(["download", SLUG, "--reveal", "-o", missing]);
      expect(shown).toMatchObject({ code: 0, stdout: "once" });
      expect(await readFile(path.join(missing, "a.txt"), "utf8")).toBe("aa");
      expect(await stored(SLUG)).toBeNull();
    });

    it("refuses a folder it can't save into before revealing anything", async () => {
      await burning({ "a.txt": "aa" });
      // Under a file, where no folder can be made.
      const file = path.join(await outputFolder(), "a-file");
      await writeFile(file, "");
      const nowhere = path.join(file, "deeper");
      for (const command of ["get", "download"]) {
        const refused = await run([command, SLUG, "--reveal", "-o", nowhere]);
        expect(refused).toMatchObject({
          code: EXIT_CODES.usage,
          stdout: "",
          stderr: `copypaste: ${printable(nowhere)} isn't a folder this can save into.\n`,
        });
      }
      expect(sentToClip()).toEqual([`GET ${CLIP_ROUTE}`, `GET ${CLIP_ROUTE}`]);
      expect(await stored(SLUG)).not.toBeNull();
    });

    it("lists no files of a sealed clip, which listing would delete", async () => {
      await burning({ "a.txt": "aa" });
      const io = ioDouble({ interactive: true, answers: ["y"] });
      const listed = await run(["files", SLUG], io);
      expect(listed).toMatchObject({
        code: EXIT_CODES.refused,
        stdout: "",
        stderr:
          "copypaste: This clip burns after reading: showing it deletes it for everyone. " +
          "Run copypaste get --reveal to show its text and save its files at once.\n",
        asked: [],
      });
      const json = await run(["files", SLUG, "--json"]);
      expect(JSON.parse(json.stderr)).toMatchObject({ error: { kind: "refused", code: "sealed" } });
      expect((await run(["files", SLUG, "--reveal"])).code).toBe(EXIT_CODES.usage);
      expect(sentToClip().filter((r) => r !== `GET ${CLIP_ROUTE}`)).toEqual([]);
      expect(await stored(SLUG)).not.toBeNull();
    });

    it("saves no file of a clip it didn't burn, which stays to fetch later", async () => {
      await burning({ "a.txt": "aa" }, false);
      const to = await outputFolder();
      const json = await run(["get", SLUG, "--reveal", "-o", to, "--json"]);
      expect(JSON.parse(json.stdout)).toMatchObject({ text: "once", burned: false, saved: [] });
      expect(await run(["get", SLUG, "--reveal", "-o", to])).toMatchObject({
        code: 0,
        stdout: "once",
        stderr: "",
      });
      expect(await readdir(to)).toEqual([]);
      expect(await stored(SLUG)).not.toBeNull();
      const download = await run(["download", SLUG, "--reveal", "-o", to]);
      expect(download).toMatchObject({ code: 0, stdout: "" });
      expect(await readdir(to)).toEqual(["a.txt"]);
    });
  });

  it("says there is no clip to list the files of", async () => {
    expect(await run(["files", SLUG])).toMatchObject({
      code: EXIT_CODES.notFound,
      stderr: "copypaste: No clip by that name: it expired, was deleted, or never existed.\n",
    });
  });

  it("prints its version, as its package says", async () => {
    for (const flag of ["--version", "-V"]) {
      expect(await run([flag])).toEqual({
        code: 0,
        stdout: `${CLI_VERSION}\n`,
        stderr: "",
        asked: [],
        clipboard: "",
        opened: [],
      });
    }
    expect(CLI_VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });

  it.each(["", ...COMMAND_NAMES])("fits the help of %j in a terminal's width", async (command) => {
    const { stdout, code } = await run([...(command ? [command] : []), "--help"]);
    expect(code).toBe(0);
    const tooWide = stdout.split("\n").filter((line) => line.length > HELP_WIDTH);
    expect(tooWide).toEqual([]);
  });

  it("takes --json past -- as an argument, not as the option", async () => {
    // A usage error, which commander says before the options are read.
    const unknown = await run(["zzz", "--", "--json"]);
    expect(unknown).toMatchObject({ code: EXIT_CODES.usage, stdout: "" });
    expect(unknown.stderr).toBe("error: unknown command 'zzz'\n");
    const named = await run(["get", "--", "--json"]);
    expect(named).toMatchObject({ code: EXIT_CODES.usage, stdout: "" });
    expect(named.stderr).toMatch(/^copypaste: A clip name is up to 64/);
  });

  describe("the clipboard, the QR code and the browser", () => {
    it.each([
      ["put", ["put", "new-clip"], "new-clip"],
      ["append", ["append", SLUG], SLUG],
    ])("%s copies the clip's link and draws it as a QR code when asked", async (_, args, slug) => {
      const url = `${SITE}/clip#${slug}`;
      const done = await run([...args, "--copy", "--qr"], ioDouble({ stdin: "words" }));
      expect(done).toMatchObject({
        code: 0,
        stdout: `${url}\n`,
        stderr: `${qrCode(url)}Copied the link.\n`,
        clipboard: url,
      });
      expect((await stored(slug))?.content).toBe("words");
    });

    it("copies the link of a clip it attached files to", async () => {
      const at = await mkdtemp(path.join(tmpdir(), "copypaste-cmd-"));
      await writeFile(path.join(at, "a.txt"), "a");
      const done = await run(["upload", SLUG, path.join(at, "a.txt"), "--copy", "--json"]);
      expect(done).toMatchObject({ code: 0, clipboard: `${SITE}/clip#${SLUG}` });
      expect(done.stderr).toBe("Attached a.txt\nCopied the link.\n");
    });

    it.each([
      ["put", ["put", "new-clip", "--copy"], "new-clip"],
      ["put with --json", ["put", "new-clip", "--copy", "--json"], "new-clip"],
      ["append", ["append", SLUG, "--copy"], SLUG],
    ])(
      "%s writes the link before a copy that fails, which loses it nothing",
      async (_, args, slug) => {
        const done = await run(args, ioDouble({ stdin: "words", noClipboard: true }));
        expect(done.code).toBe(EXIT_CODES.usage);
        expect(done.stdout).toContain(`${SITE}/clip#${slug}`);
        expect(done.stderr).toContain(NO_CLIPBOARD);
        expect((await stored(slug))?.content).toBe("words");
      },
    );

    it("writes the link of a clip it attached to before a copy that fails", async () => {
      const at = await mkdtemp(path.join(tmpdir(), "copypaste-cmd-"));
      await writeFile(path.join(at, "a.txt"), "a");
      const done = await run(
        ["upload", SLUG, path.join(at, "a.txt"), "--copy"],
        ioDouble({ noClipboard: true }),
      );
      expect(done).toMatchObject({ code: EXIT_CODES.usage, stdout: `${SITE}/clip#${SLUG}\n` });
      expect((await wholeClip(elsewhere())).files).toHaveLength(1);
    });

    it("writes a clip's text before a copy of it that fails", async () => {
      await seedClip("hello");
      const done = await run(["get", SLUG, "--copy"], ioDouble({ noClipboard: true }));
      expect(done).toMatchObject({ code: EXIT_CODES.usage, stdout: "hello" });
    });

    it("copies nothing, and draws nothing, unless asked", async () => {
      const done = await run(["put", "new-clip"], ioDouble({ stdin: "words", clipboard: "kept" }));
      expect(done).toMatchObject({ code: 0, stderr: "", clipboard: "kept" });
    });

    it.each([
      ["put", ["put", "new-clip", "--paste"], "new-clip"],
      ["put without a name", ["put", "--paste", "--json"], null],
      ["append", ["append", SLUG, "--paste"], SLUG],
    ])("%s takes the text from the clipboard, reading no input", async (_, args, named) => {
      const done = await run(args, ioDouble({ stdin: "never read", clipboard: "copied words" }));
      expect(done).toMatchObject({ code: 0, asked: [] });
      const slug = named ?? (JSON.parse(done.stdout) as { slug: string }).slug;
      expect((await stored(slug))?.content).toBe("copied words");
    });

    it.each([
      [["put", "new-clip", "notes.txt", "--paste"], "Take the text from a file or the clipboard"],
      [["put", "new-clip", "--paste"], "The clipboard holds text no clip can hold."],
    ])("refuses %j, sending nothing", async (args, words) => {
      const done = await run(args, ioDouble({ clipboard: "a\u0000b" }));
      expect(done.code).toBe(EXIT_CODES.usage);
      expect(done.stderr).toContain(words);
      expect(sent().filter((r) => !r.startsWith("GET "))).toEqual([]);
      expect(await stored("new-clip")).toBeNull();
    });

    it("gets a clip's text onto the clipboard too", async () => {
      await seedClip("hello");
      const done = await run(["get", SLUG, "--copy"]);
      expect(done).toMatchObject({ code: 0, stdout: "hello", clipboard: "hello" });
      expect(done.stderr).toBe("Copied the text.\n");
    });

    it("copies a burned clip's text once its files are saved", async () => {
      const by = elsewhere();
      await createClip(by, SLUG, "once", { ...PLAIN, burnAfterRead: true });
      await attachAs("a.txt", { by, text: "aa" });
      const to = await mkdtemp(path.join(tmpdir(), "copypaste-out-"));
      const done = await run(["get", SLUG, "--reveal", "--copy", "-o", to]);
      expect(done).toMatchObject({ code: 0, stdout: "once", clipboard: "once" });
      expect(done.stderr).toBe(`Saved ${path.join(to, "a.txt")}\nCopied the text.\n`);
    });

    it("opens a clip's page in the browser, asking the site nothing", async () => {
      const done = await run(["open", SLUG, "--json"]);
      expect(done).toMatchObject({ code: 0, opened: [`${SITE}/clip#${SLUG}`] });
      expect(JSON.parse(done.stdout)).toEqual({ slug: SLUG, url: `${SITE}/clip#${SLUG}` });
      expect(sent()).toEqual([]);
    });
  });

  describe("config", () => {
    /** The io of a run whose config folder is a fresh one. */
    const withConfig = () => {
      const xdg = mkdtempSync(path.join(tmpdir(), "copypaste-config-"));
      return () => ioDouble({ env: { XDG_CONFIG_HOME: xdg } });
    };

    it("sets, shows and unsets the default site, in words or as JSON", async () => {
      const io = withConfig();
      expect(await run(["config"], io())).toMatchObject({ code: 0, stdout: "" });
      expect(await run(["config", "set", "server", "https://copy.example/paste/"], io())).toEqual({
        code: 0,
        stdout: "",
        stderr: "Set server to https://copy.example/paste.\n",
        asked: [],
        clipboard: "",
        opened: [],
      });
      expect((await run(["config"], io())).stdout).toBe("server=https://copy.example/paste\n");
      expect((await run(["config", "list", "--json"], io())).stdout).toBe(
        '{"server":"https://copy.example/paste"}\n',
      );
      expect((await run(["config", "get", "server"], io())).stdout).toBe(
        "https://copy.example/paste\n",
      );
      expect(await run(["config", "unset", "server", "--json"], io())).toMatchObject({
        code: 0,
        stdout: '{"key":"server","value":null}\n',
      });
      expect(await run(["config", "get", "server", "--json"], io())).toMatchObject({
        code: 0,
        stdout: '{"key":"server","value":null}\n',
      });
      expect((await run(["config", "get", "server"], io())).stdout).toBe("");
      expect(sent()).toEqual([]);
    });

    it.each([
      [["config", "set", "colour", "x"], "Allowed choices are server."],
      [["config", "get", "colour"], "Allowed choices are server."],
      [
        ["config", "set", "server", "ftp://x"],
        "The site's URL must start with https:// or http://",
      ],
    ])("refuses %j, changing nothing", async (args, words) => {
      const io = withConfig();
      const done = await run(args, io());
      expect(done.code).toBe(EXIT_CODES.usage);
      expect(done.stderr).toContain(words);
      expect((await run(["config"], io())).stdout).toBe("");
    });

    it("puts a bare name on the site the config keeps", async () => {
      const io = withConfig();
      await run(["config", "set", "server", "https://kept.example"], io());
      await seedClip("hello");
      const servers: string[] = [];
      const reading = io();
      const code = await runCli(["node", "copypaste", "get", SLUG], reading.io, {
        connect: (server, asking) => {
          servers.push(server);
          return cliOnSite(asking, undefined, ownerTokens);
        },
        liveSync: async () => null,
        stopSignal: () => AbortSignal.abort(),
      });
      expect(code).toBe(0);
      expect(servers).toEqual(["https://kept.example"]);
      expect(reading.written.stdout).toBe("hello");
    });
  });

  it("shows the help when given no command, with --json too", async () => {
    const json = await run(["--json"]);
    expect(json.code).toBe(EXIT_CODES.usage);
    expect(json.stderr).toContain("Usage: copypaste [options] [command]");
  });
});

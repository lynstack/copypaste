import type * as FsPromises from "node:fs/promises";
import { chmod, mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { longestResendWait } from "@copypaste/client/outbox";
import { FILE_CHUNK_BYTES, SEALED_FILE_CHUNK_BYTES, sealedFileBytes } from "@copypaste/core/limits";
import type * as ClipKeys from "@copypaste/crypto/clip-keys";
import { newLinkSecret } from "@copypaste/crypto/link-key";
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { setupTestSite } from "@copypaste/server/test-site";
import { defined } from "@copypaste/vitest-config";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Cli, openClip } from "./clips.ts";
import { NO_ANSWER_TRYING_AGAIN } from "./failure-words.ts";
import { downloadFiles, listFiles, mimeOf, shownFile, uploadFiles } from "./files.ts";
import { PASSPHRASE_ENV } from "./passphrase.ts";
import {
  advanceSettled,
  attachAs,
  CLIP_ROUTE,
  cliOnSite,
  FILES_ROUTE,
  elsewhere,
  fakeTimers,
  PLAIN,
  seedClip,
  SLUG,
  wholeClip,
} from "./test/cli-site.ts";
import { ioDouble } from "./test/io-double.ts";

const { maxFileBytes: MAX_FILE_BYTES, maxFiles: MAX_FILES_PER_CLIP } = TEST_SITE_LIMITS;

vi.mock("@copypaste/crypto/clip-keys", async (importOriginal) => {
  const real = await importOriginal<typeof ClipKeys>();
  const { fastSlotKeys } = await import("./test/fast-keys.ts");
  return { ...real, passphraseSlotKeys: fastSlotKeys(real.passphraseSlotKeys) };
});

/** While set, what giving a file a second name, or copying it to a new one, fails with. */
const fileSystem = { linkFails: null as string | null, copyFails: null as string | null };
const failingWith = (code: string) => Object.assign(new Error(code), { code });
vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof FsPromises>();
  return {
    ...real,
    link: async (...args: Parameters<typeof real.link>) => {
      if (fileSystem.linkFails) throw failingWith(fileSystem.linkFails);
      return real.link(...args);
    },
    copyFile: async (...args: Parameters<typeof real.copyFile>) => {
      if (fileSystem.copyFails) throw failingWith(fileSystem.copyFails);
      return real.copyFile(...args);
    },
  };
});
afterEach(() => {
  fileSystem.linkFails = null;
  fileSystem.copyFails = null;
});

const { site, failNext, onNext, sent, settled } = setupTestSite();

const plain = PLAIN;
/** The secret a secret link carries after the name. */
const SECRET = newLinkSecret();
/** The requests the device under test sent, the site's settings left out. */
const sentToClip = () => sent().filter((r) => r !== "GET /api/settings");
const folder = () => mkdtemp(path.join(tmpdir(), "copypaste-files-"));

/** `downloadFiles` on the clip `SLUG`, as `download` opens it unrevealed on `cli`. */
async function downloadFrom(
  cli: Cli,
  names: readonly string[],
  saving: { folder: string; overwrite: boolean },
) {
  return downloadFiles(cli, await openClip(cli, SLUG, false), names, saving);
}

/** Files written in a new folder, by name. */
async function filesIn(files: Record<string, string>) {
  const at = await folder();
  for (const [name, text] of Object.entries(files)) await writeFile(path.join(at, name), text);
  return (name: string) => path.join(at, name);
}

describe("uploadFiles and downloadFiles", () => {
  it("attach files by their names and types, and save them back", async () => {
    await seedClip("");
    const cli = cliOnSite();
    const at = await filesIn({ "notes.md": "# notes", "data.bin": "\u0000\u0001" });
    expect(await uploadFiles(cli, SLUG, [at("notes.md"), at("data.bin")], plain)).toEqual({
      attached: ["notes.md", "data.bin"],
      created: false,
    });
    expect((await listFiles(cli, SLUG)).map(({ name, mime }) => [name, mime])).toEqual([
      ["notes.md", "text/markdown"],
      ["data.bin", "application/octet-stream"],
    ]);
    const to = await folder();
    const saved = await downloadFrom(cli, ["notes.md"], { folder: to, overwrite: false });
    expect(saved).toEqual([path.join(to, "notes.md")]);
    expect(await readFile(path.join(to, "notes.md"), "utf8")).toBe("# notes");
  });

  it("say they try again while the site doesn't answer, then attach the file once", async () => {
    await seedClip("");
    const at = await filesIn({ "notes.md": "# notes" });
    fakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(1); // each wait its longest
    failNext("POST", FILES_ROUTE, "offline");
    const { io, written } = ioDouble();
    const cli = cliOnSite(io);
    const uploading = uploadFiles(cli, SLUG, [at("notes.md")], plain);
    // Read and sealed first: the registration's wait starts once it failed.
    await vi.waitFor(() => expect(written.stderr).toBe(NO_ANSWER_TRYING_AGAIN));
    await advanceSettled(settled)(longestResendWait(0));
    expect(await uploading).toEqual({ attached: ["notes.md"], created: false });
    expect(written.stderr).toBe(`${NO_ANSWER_TRYING_AGAIN}Attached notes.md\n`);
    expect((await listFiles(cli, SLUG)).map(({ name }) => name)).toEqual(["notes.md"]);
  });

  it("attach to the clip another device made once the name was found free", async () => {
    const at = await filesIn({ "notes.md": "# notes" });
    onNext("PUT", CLIP_ROUTE, () => seedClip("theirs"));
    const cli = cliOnSite();
    // Not made here: a setting asked for a new clip changed nothing on theirs.
    expect(await uploadFiles(cli, SLUG, [at("notes.md")], plain)).toEqual({
      attached: ["notes.md"],
      created: false,
    });
    expect((await listFiles(cli, SLUG)).map(({ name }) => name)).toEqual(["notes.md"]);
    expect((await openClip(cli, SLUG, false)).clip.content).toBe("theirs");
  });

  it("attach nothing to a burn-after-read clip another device made meanwhile", async () => {
    const at = await filesIn({ "notes.md": "# notes" });
    const by = elsewhere();
    onNext("PUT", CLIP_ROUTE, () => seedClip("theirs", { by, burnAfterRead: true }));
    await expect(uploadFiles(cliOnSite(), SLUG, [at("notes.md")], plain)).rejects.toMatchObject({
      code: "deniedAttachFiles",
    });
    expect((await wholeClip(by)).files).toEqual([]);
  });

  it("seal an encrypted clip's file names and bytes, which only its key opens", async () => {
    const cli = cliOnSite(ioDouble({ env: { [PASSPHRASE_ENV]: "correct horse" } }).io);
    const at = await filesIn({ "secret.txt": "sealed bytes" });
    await uploadFiles(cli, SLUG, [at("secret.txt")], { ...plain, encrypt: true });
    const [file] = (await wholeClip(cli)).files;
    // Under a key of its own, wrapped under the clip's.
    expect(file?.wrappedKey).toEqual(expect.any(String));
    expect(file?.name).not.toContain("secret");
    expect(file?.mime).toBe("application/octet-stream");
    const [bytes] = site.stored.values();
    expect(new TextDecoder().decode(bytes)).not.toContain("sealed");

    const to = await folder();
    await downloadFrom(cli, [], { folder: to, overwrite: false });
    expect(await readFile(path.join(to, "secret.txt"), "utf8")).toBe("sealed bytes");
  });

  it("seal and open a file of several chunks through the disk, leaving nothing else on it", async () => {
    const cli = cliOnSite(ioDouble({ env: { [PASSPHRASE_ENV]: "correct horse" } }).io);
    const large = Uint8Array.from({ length: 2 * FILE_CHUNK_BYTES + 77 }, (_, i) => i % 251);
    const from = await folder();
    await writeFile(path.join(from, "large.bin"), large);
    const to = await folder();
    // A temporary folder of the test's own: the system's holds what other tests seal meanwhile.
    const temporary = await folder();
    vi.stubEnv("TMPDIR", temporary);
    await uploadFiles(cli, SLUG, [path.join(from, "large.bin")], { ...plain, encrypt: true });
    const [stored] = site.stored.values();
    expect(stored?.length).toBe(sealedFileBytes(large.length));
    expect(await readdir(temporary)).toEqual([]);

    await downloadFrom(cli, [], { folder: to, overwrite: false });
    expect(await readdir(to)).toEqual(["large.bin"]);
    expect(new Uint8Array(await readFile(path.join(to, "large.bin")))).toEqual(large);
  });

  it("keep the file a download would write over, and leave no other, when its bytes don't open", async () => {
    const cli = cliOnSite(ioDouble({ env: { [PASSPHRASE_ENV]: "correct horse" } }).io);
    const at = await filesIn({ "secret.txt": "x".repeat(FILE_CHUNK_BYTES + 5) });
    await uploadFiles(cli, SLUG, [at("secret.txt")], { ...plain, encrypt: true });
    // Its last chunk cut off in the store: the first opens, the file doesn't.
    for (const [key, bytes] of site.stored) {
      site.stored.set(key, bytes.slice(0, SEALED_FILE_CHUNK_BYTES));
    }
    const to = await folder();
    await writeFile(path.join(to, "secret.txt"), "old");
    await expect(downloadFrom(cli, [], { folder: to, overwrite: true })).rejects.toMatchObject({
      name: "OperationError",
    });
    expect(await readdir(to)).toEqual(["secret.txt"]);
    expect(await readFile(path.join(to, "secret.txt"), "utf8")).toBe("old");
  });

  it("save by a copy on a file system with no second names, still writing over nothing", async () => {
    await seedClip("");
    const cli = cliOnSite();
    const at = await filesIn({ "a.txt": "new" });
    await uploadFiles(cli, SLUG, [at("a.txt")], plain);
    fileSystem.linkFails = "EPERM";
    const to = await folder();
    const saving = { folder: to, overwrite: false };
    expect(await downloadFrom(cli, [], saving)).toEqual([path.join(to, "a.txt")]);
    expect(await readFile(path.join(to, "a.txt"), "utf8")).toBe("new");
    await writeFile(path.join(to, "a.txt"), "old");
    await expect(downloadFrom(cli, [], saving)).rejects.toMatchObject({
      message: `${path.join(to, "a.txt")} exists. Pass --force to write over it.`,
    });
    expect(await readFile(path.join(to, "a.txt"), "utf8")).toBe("old");
    // Neither way: said as the file it couldn't write, nothing left beside it.
    fileSystem.copyFails = "EACCES";
    const other = await folder();
    await expect(downloadFrom(cli, [], { ...saving, folder: other })).rejects.toMatchObject({
      kind: "usage",
      message: `Can't write ${path.join(other, "a.txt")}.`,
    });
    expect(await readdir(other)).toEqual([]);
  });

  it("send nothing when one file can't be read or is too large", async () => {
    await seedClip("");
    const cli = cliOnSite();
    const at = await filesIn({ "ok.txt": "ok" });
    await expect(
      uploadFiles(cli, SLUG, [at("ok.txt"), at("missing.txt")], plain),
    ).rejects.toMatchObject({ kind: "usage", message: `Can't read ${at("missing.txt")}.` });
    await writeFile(at("big.bin"), new Uint8Array(MAX_FILE_BYTES + 1));
    await expect(uploadFiles(cli, SLUG, [at("big.bin")], plain)).rejects.toMatchObject({
      kind: "refused",
      code: "fileTooLarge",
    });
    expect(sentToClip()).toEqual([]);
  });

  it("write over a file only when asked, and say which names the clip lacks", async () => {
    await seedClip("");
    const cli = cliOnSite();
    const at = await filesIn({ "a.txt": "new" });
    await uploadFiles(cli, SLUG, [at("a.txt")], plain);
    const to = await folder();
    await writeFile(path.join(to, "a.txt"), "old");
    const options = { folder: to, overwrite: false };
    await expect(downloadFrom(cli, [], options)).rejects.toMatchObject({
      kind: "usage",
      message: `${path.join(to, "a.txt")} exists. Pass --force to write over it.`,
    });
    expect(await readFile(path.join(to, "a.txt"), "utf8")).toBe("old");
    await downloadFrom(cli, [], { ...options, overwrite: true });
    expect(await readFile(path.join(to, "a.txt"), "utf8")).toBe("new");
    await expect(downloadFrom(cli, ["b.txt"], options)).rejects.toMatchObject({
      kind: "notFound",
      message: "No file named b.txt in this clip.",
    });
  });

  it("save a file under its own name only, never one leaving the folder", async () => {
    await seedClip("");
    await attachAs("../../escape.txt");
    const cli = cliOnSite();
    const to = await folder();
    expect(await downloadFrom(cli, [], { folder: to, overwrite: false })).toEqual([
      path.join(to, "escape.txt"),
    ]);
  });

  it("save no file named for the folder itself", async () => {
    await seedClip("");
    await attachAs("..");
    const to = await folder();
    await expect(
      downloadFrom(cliOnSite(), [], { folder: to, overwrite: false }),
    ).rejects.toMatchObject({ kind: "usage", message: "Can't save a file named ..." });
  });

  it("say a clip has no files", async () => {
    await seedClip("");
    await expect(
      downloadFrom(cliOnSite(), [], { folder: ".", overwrite: false }),
    ).rejects.toMatchObject({ kind: "notFound", message: "This clip has no files." });
  });
});

describe("mimeOf", () => {
  it.each([
    ["a.PNG", "image/png"],
    ["notes.md", "text/markdown"],
    ["archive.tar.gz", "application/octet-stream"],
    ["Makefile", "application/octet-stream"],
  ])("types %s as %s", (name, mime) => {
    expect(mimeOf(name)).toBe(mime);
  });
});

describe("files that can't be opened or saved", () => {
  it.each([
    ["a passphrase", { encrypt: true }, null, "Wrong passphrase."],
    ["a link's secret", { linkSecret: SECRET }, SECRET, "This link's key doesn't open this clip."],
  ])(
    "says a file whose name won't open under the clip's key, opened by %s, as that key being wrong",
    async (_, made, secret, message) => {
      const by = { ...elsewhere("correct horse"), linkSecret: secret };
      const { clip } = await seedClip("", { by, ...made });
      await attachAs("not sealed under this key", { by, keyId: clip.keyId });
      const io = ioDouble({ env: { [PASSPHRASE_ENV]: "correct horse" } }).io;
      const cli = { ...cliOnSite(io), linkSecret: secret };
      await expect(listFiles(cli, SLUG)).rejects.toMatchObject({ kind: "passphrase", message });
    },
  );

  it("make the folder named, and the folders above it, when missing", async () => {
    await seedClip("");
    const cli = cliOnSite();
    const at = await filesIn({ "a.txt": "a" });
    await uploadFiles(cli, SLUG, [at("a.txt")], plain);
    const missing = path.join(await folder(), "missing", "deeper");
    expect(await downloadFrom(cli, [], { folder: missing, overwrite: false })).toEqual([
      path.join(missing, "a.txt"),
    ]);
    expect(await readFile(path.join(missing, "a.txt"), "utf8")).toBe("a");
  });

  it("say a download the store refuses, or a folder it can't save into, saving nothing", async () => {
    await seedClip("");
    const cli = cliOnSite();
    const at = await filesIn({ "a.txt": "a" });
    await uploadFiles(cli, SLUG, [at("a.txt")], plain);
    const readOnly = await folder();
    await chmod(readOnly, 0o555);
    // A file, a path under one, where no folder can be made, and a folder this user can't write.
    for (const notFolder of [at("a.txt"), path.join(at("a.txt"), "deeper"), readOnly]) {
      await expect(
        downloadFrom(cli, [], { folder: notFolder, overwrite: false }),
      ).rejects.toMatchObject({
        kind: "usage",
        message: `${notFolder} isn't a folder this can save into.`,
      });
    }
    const taken = await folder();
    await mkdir(path.join(taken, "a.txt"));
    // Written over with --force: a folder is no file to write over.
    await expect(downloadFrom(cli, [], { folder: taken, overwrite: true })).rejects.toMatchObject({
      kind: "usage",
      message: `Can't write ${path.join(taken, "a.txt")}.`,
    });
    site.stored.clear();
    const to = await folder();
    await expect(downloadFrom(cli, [], { folder: to, overwrite: false })).rejects.toMatchObject({
      kind: "failed",
      message: "Couldn't download a.txt (error 404).",
    });
    expect(await readdir(to)).toEqual([]);
  });
});

describe("attaching to a clip that can't take more", () => {
  it("refuses a burn-after-read clip sealed here, revealing nothing", async () => {
    const { by } = await seedClip("", { burnAfterRead: true });
    const cli = cliOnSite(ioDouble({ interactive: true, answers: ["y"] }).io);
    const at = await filesIn({ "a.txt": "a" });
    await expect(uploadFiles(cli, SLUG, [at("a.txt")], plain)).rejects.toMatchObject({
      kind: "refused",
      code: "deniedAttachFiles",
    });
    expect(sentToClip()).toEqual([`GET ${CLIP_ROUTE}`]);
    expect((await wholeClip(by)).files).toEqual([]);
  });

  it(`refuses more than ${MAX_FILES_PER_CLIP} files before making or asking anything`, async () => {
    const names = Array.from({ length: MAX_FILES_PER_CLIP + 1 }, (_, i) => `f${i}.txt`);
    const at = await filesIn(Object.fromEntries(names.map((name) => [name, "x"])));
    await expect(uploadFiles(cliOnSite(), SLUG, names.map(at), plain)).rejects.toMatchObject({
      kind: "refused",
      code: "filesFull",
      message: `A clip holds at most ${MAX_FILES_PER_CLIP} files on this site.`,
    });
    expect(sentToClip()).toEqual([]);
  });

  it("attaches no file on a site that takes none, making and asking nothing", async () => {
    site.fileStore = false;
    const at = await filesIn({ "a.txt": "x" });
    await expect(uploadFiles(cliOnSite(), SLUG, [at("a.txt")], plain)).rejects.toMatchObject({
      kind: "refused",
      code: "filesOff",
      message: "This site doesn't take files.",
    });
    expect(sentToClip()).toEqual([]);
  });

  it("downloads no file stored before the site stopped taking them, and says why", async () => {
    await seedClip("");
    await attachAs("a.txt");
    site.fileStore = false;
    const saving = { folder: await folder(), overwrite: false };
    // The API's refusal, which the program words (`REFUSAL_WORDS`).
    await expect(downloadFrom(cliOnSite(), [], saving)).rejects.toMatchObject({
      status: 409,
      code: "filesOff",
    });
    expect(await readdir(saving.folder)).toEqual([]);
  });

  it("refuses an empty file before attaching any of the others", async () => {
    const { by } = await seedClip("");
    const at = await filesIn({ "ok.txt": "ok", "blank.txt": "" });
    await expect(
      uploadFiles(cliOnSite(), SLUG, [at("ok.txt"), at("blank.txt")], plain),
    ).rejects.toMatchObject({
      kind: "refused",
      code: "emptyFile",
      message: `${at("blank.txt")} is empty, and empty files can't be attached.`,
    });
    expect(sentToClip()).toEqual([]);
    expect((await wholeClip(by)).files).toEqual([]);
  });

  it("refuses files past what the clip has room for, sending none", async () => {
    const { by } = await seedClip("");
    const cli = cliOnSite();
    const held = await filesIn({ "held.txt": "x", "one.txt": "1", "two.txt": "2" });
    for (let i = 0; i < MAX_FILES_PER_CLIP - 1; i++) {
      await uploadFiles(cli, SLUG, [held("held.txt")], plain);
    }
    await expect(
      uploadFiles(cli, SLUG, [held("one.txt"), held("two.txt")], plain),
    ).rejects.toMatchObject({
      kind: "refused",
      code: "filesFull",
      message: `A clip holds at most ${MAX_FILES_PER_CLIP} files on this site; this one has ${MAX_FILES_PER_CLIP - 1}.`,
    });
    expect((await wholeClip(by)).files).toHaveLength(MAX_FILES_PER_CLIP - 1);
  });

  it("stops when another device fills the clip meanwhile, as the site refuses", async () => {
    const { by } = await seedClip("");
    onNext("POST", FILES_ROUTE, async () => {
      for (let i = 0; i < MAX_FILES_PER_CLIP; i++) await attachAs(`theirs-${i}.txt`);
    });
    const at = await filesIn({ "mine.txt": "m" });
    await expect(uploadFiles(cliOnSite(), SLUG, [at("mine.txt")], plain)).rejects.toMatchObject({
      code: "filesFull",
    });
    const names = (await wholeClip(by)).files.map((f) => f.name);
    expect(names).toEqual(Array.from({ length: MAX_FILES_PER_CLIP }, (_, i) => `theirs-${i}.txt`));
  });
});

describe("shownFile", () => {
  it("says a file whose own key won't unwrap under the clip's is under a wrong key", async () => {
    const by = elsewhere("right");
    await seedClip("x", { by, encrypt: true });
    // Its own key wrapped under another clip key than the clip's.
    await attachAs("a.txt", { by, keyId: defined(by.heldKeys.get(SLUG)).keyId });
    const cli = cliOnSite(ioDouble({ env: { [PASSPHRASE_ENV]: "right" } }).io);
    const { clip, key } = await openClip(cli, SLUG, false);
    await expect(shownFile(cli, defined(clip.files[0]), key)).rejects.toMatchObject({
      kind: "passphrase",
      message: "Wrong passphrase.",
    });
  });
});

import { defined } from "@copypaste/vitest-config";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SHARE_FORM_OVERHEAD_BYTES } from "./share-worker";
import { SHARE_ERROR_PARAM, SHARE_MAX_BYTES, SHARE_TTL_MS } from "./shared-entry";
import { discardShares, shareText, waitingShares } from "./shared-inbox";
import { fakeIndexedDb } from "../../../test/fake-indexed-db";
import {
  runShareWorker,
  SHARE_ORIGIN,
  type SharedFields,
  sharePost as postTo,
} from "../../../test/share-worker-double";

const HOME = "/paste";
let fake: ReturnType<typeof fakeIndexedDb>;
const runWorker = () => runShareWorker(fake, HOME);
const sharePost = (fields: SharedFields) => postTo(fields, HOME);
const ORIGIN = SHARE_ORIGIN;

const fileOf = (name: string, bytes: number) => new File([new Uint8Array(bytes)], name);

/** Where `response` sends the browser, and with which status. */
const redirect = (response: Response | undefined) => ({
  status: response?.status,
  location: response?.headers.get("location"),
});

const HOME_URL = `${ORIGIN}${HOME}`;
const homeWith = (error: string) => `${HOME_URL}?${SHARE_ERROR_PARAM}=${error}`;

beforeEach(() => {
  fake = fakeIndexedDb();
  vi.stubGlobal("indexedDB", fake.factory);
});

describe("the share worker", () => {
  it("keeps a share for the home page, which finds it there until it is discarded", async () => {
    const respond = runWorker();
    const files = [fileOf("a.png", 10), fileOf("b.pdf", 20)];
    const response = await respond(sharePost({ title: "T", text: "words", url: "", files }));
    expect(redirect(response)).toEqual({ status: 303, location: HOME_URL });
    const [share, ...rest] = await waitingShares();
    expect(rest).toEqual([]);
    expect(share).toMatchObject({ title: "T", text: "words", url: "", bytes: 36 });
    expect(defined(share).files.map((f) => [f.name, f.size])).toEqual([
      ["a.png", 10],
      ["b.pdf", 20],
    ]);
    await discardShares([defined(share).id]);
    await expect(waitingShares()).resolves.toEqual([]);
  });

  it("leaves every request but a post to the network", async () => {
    const respond = runWorker();
    await expect(respond(new Request(`${ORIGIN}${HOME}/clip-share/`))).resolves.toBeUndefined();
  });

  it("opens the home page alone for a share with nothing in it, keeping nothing", async () => {
    const respond = runWorker();
    const response = await respond(sharePost({ text: "", files: [fileOf("empty", 0)] }));
    expect(redirect(response)).toEqual({ status: 303, location: HOME_URL });
    expect(fake.dbs.size).toBe(0);
  });

  it("refuses a share past the limit, unread when its length says so", async () => {
    const respond = runWorker();
    const declared = new Request(`${ORIGIN}${HOME}/clip-share/`, {
      method: "POST",
      headers: { "content-length": String(SHARE_MAX_BYTES + SHARE_FORM_OVERHEAD_BYTES + 1) },
      body: "x",
    });
    const formData = vi.spyOn(declared, "formData");
    expect(redirect(await respond(declared))).toEqual({
      status: 303,
      location: homeWith("too_large"),
    });
    expect(formData).not.toHaveBeenCalled();
    const counted = sharePost({ files: [fileOf("big", SHARE_MAX_BYTES + 1)] });
    expect(redirect(await respond(counted)).location).toBe(homeWith("too_large"));
    expect(fake.dbs.size).toBe(0);
  });

  it("sends the home page word that the share failed when it can't be stored", async () => {
    const respond = runWorker();
    fake.env.failNext = true;
    expect(redirect(await respond(sharePost({ text: "words" }))).location).toBe(homeWith("failed"));
    expect(redirect(await respond(new Request(`${ORIGIN}/x`, { method: "POST" }))).location).toBe(
      homeWith("failed"),
    );
  });

  it("reads a body its length says may hold what fits, past the limit by its form's encoding", async () => {
    const respond = runWorker();
    const request = sharePost({ text: "fits" });
    request.headers.set("content-length", String(SHARE_MAX_BYTES + SHARE_FORM_OVERHEAD_BYTES));
    expect(redirect(await respond(request)).location).toBe(HOME_URL);
    expect((await waitingShares()).map((s) => s.text)).toEqual(["fits"]);
  });

  it("keeps every share while together they hold no more than the limit", async () => {
    const respond = runWorker();
    vi.useFakeTimers({ toFake: ["Date"], now: 0 });
    const half = SHARE_MAX_BYTES / 2;
    await respond(sharePost({ files: [fileOf("a", half)] }));
    vi.setSystemTime(1);
    await respond(sharePost({ files: [fileOf("b", half)] }));
    expect((await waitingShares(1)).map((s) => defined(s.files[0]).name)).toEqual(["a", "b"]);
    vi.useRealTimers();
  });

  it("drops the oldest shares until a new one fits, and those past their time", async () => {
    const respond = runWorker();
    vi.useFakeTimers({ toFake: ["Date"], now: 0 });
    const third = Math.floor(SHARE_MAX_BYTES / 3);
    await respond(sharePost({ text: "old", files: [fileOf("old", third)] }));
    vi.setSystemTime(1);
    await respond(sharePost({ text: "mid", files: [fileOf("mid", third)] }));
    vi.setSystemTime(2);
    await respond(sharePost({ text: "new", files: [fileOf("new", third)] }));
    expect((await waitingShares(2)).map((s) => s.text)).toEqual(["mid", "new"]);
    vi.setSystemTime(1 + SHARE_TTL_MS);
    await respond(sharePost({ text: "later" }));
    // The worker deleted "mid" itself, a day old to the millisecond.
    const stored = [...defined(fake.dbs.get("copypaste:shared")).values()] as { text: string }[];
    expect(stored.map((s) => s.text).sort()).toEqual(["later", "new"]);
    vi.useRealTimers();
  });

  it("keeps a share of the limit exactly, and no file with nothing in it", async () => {
    const respond = runWorker();
    const response = await respond(
      sharePost({ files: [fileOf("whole", SHARE_MAX_BYTES - 1), fileOf("empty", 0)], text: "a" }),
    );
    expect(redirect(response).location).toBe(HOME_URL);
    const [kept] = await waitingShares();
    expect(defined(kept).files.map((f) => f.name)).toEqual(["whole"]);
    expect(defined(kept).bytes).toBe(SHARE_MAX_BYTES);
  });
});

describe("waitingShares", () => {
  it("opens no storage in a browser no share reached", async () => {
    await expect(waitingShares()).resolves.toEqual([]);
    expect(fake.dbs.size).toBe(0);
  });

  it("deletes the shares past their time, and records it can't read", async () => {
    const respond = runWorker();
    vi.useFakeTimers({ toFake: ["Date"], now: 1000 });
    await respond(sharePost({ text: "kept" }));
    vi.useRealTimers();
    defined(fake.dbs.get("copypaste:shared")).set("odd", { text: 1 });
    expect((await waitingShares(1000 + SHARE_TTL_MS - 1)).map((s) => s.text)).toEqual(["kept"]);
    expect([...defined(fake.dbs.get("copypaste:shared")).keys()]).toHaveLength(1);
    await expect(waitingShares(1000 + SHARE_TTL_MS)).resolves.toEqual([]);
    expect(fake.dbs.get("copypaste:shared")?.size).toBe(0);
  });
});

describe("a stored share", () => {
  const valid = { sharedAt: 0, bytes: 1, title: "", text: "a", url: "", files: [] as File[] };
  it.each([
    ["no object", null],
    ["text", "a share"],
    ["no time", { ...valid, sharedAt: "0" }],
    ["no size", { ...valid, bytes: undefined }],
    ["no title", { ...valid, title: 1 }],
    ["no text", { ...valid, text: null }],
    ["no link", { ...valid, url: undefined }],
    ["no files", { ...valid, files: "a.png" }],
    ["a file that isn't one", { ...valid, files: [{ name: "a.png" }] }],
  ])("is deleted unread when it has %s", async (_, record) => {
    const store = new Map<IDBValidKey, unknown>([
      ["kept", { ...valid, files: [new File(["x"], "a.png")] }],
      ["odd", record],
    ]);
    fake.dbs.set("copypaste:shared", store);
    expect((await waitingShares(1)).map((s) => s.id)).toEqual(["kept"]);
    expect([...store.keys()]).toEqual(["kept"]);
  });

  it("is offered after those that arrived before it, whatever its key", async () => {
    fake.dbs.set(
      "copypaste:shared",
      new Map([
        ["a", { ...valid, text: "later", sharedAt: 2 }],
        ["b", { ...valid, text: "earlier", sharedAt: 1 }],
      ]),
    );
    expect((await waitingShares(3)).map((s) => s.text)).toEqual(["earlier", "later"]);
  });

  it("waits a day from when it arrived", async () => {
    fake.dbs.set("copypaste:shared", new Map([["a", { ...valid, sharedAt: 0 }]]));
    const day = 24 * 60 * 60 * 1000;
    await expect(waitingShares(day - 1)).resolves.toHaveLength(1);
    await expect(waitingShares(day)).resolves.toEqual([]);
  });
});

describe("shareText", () => {
  it.each([
    ["each part on a line", { title: "T", text: "words", url: "https://a" }, "T\nwords\nhttps://a"],
    [
      "a link the text holds once",
      { title: "", text: "see https://a", url: "https://a" },
      "see https://a",
    ],
    [
      "a title the text holds once",
      { title: "Page", text: "Page https://a", url: "" },
      "Page https://a",
    ],
    ["no empty lines", { title: "", text: "", url: "https://a" }, "https://a"],
    ["nothing for nothing", { title: "", text: "", url: "" }, ""],
  ])("joins %s", (_, share, text) => {
    expect(shareText(share)).toBe(text);
  });
});

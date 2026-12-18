import { describe, expect, it } from "vitest";
import { LOCALES } from "../locale";
import { MESSAGES } from "./index";

/** What each entry that takes arguments is called with here, by its path in the catalog. */
const SAMPLES: Record<string, unknown[]> = {
  "theme.button": ["Dark"],
  "site.languageButton": ["EN", "English"],
  "clip.status.loadedAt": ["21:37"],
  "clip.status.dayEndsAt": ["07:00", true],
  "clip.status.liveSyncAddressSpentHint": ["07:00"],
  "clip.status.liveSyncSiteSpentHint": ["07:00"],
  "links.view.notLive.addressSpent": ["07:00"],
  "links.view.notLive.siteSpent": ["07:00"],
  "home.create.remove": ["a.txt"],
  "home.create.after": ["15 minutes"],
  "home.create.expiresAfter": ["15 minutes"],
  "home.create.hint": [10, "50 MB"],
  "time.daysHours": [2, 3],
  "time.hoursMinutes": [1, 30],
  "time.span": [90],
  "time.added": [15],
  "files.skippedEmpty": [["a.txt", "b.txt"]],
  "files.skippedTooBig": [["a.txt"], 10 * 1024 * 1024],
  "files.skippedOverLimit": [2, 10],
  "clip.editor.endedTextKept": ["Gone."],
  "clip.expiry.keptWhileUsedHint": [7],
  "home.create.unused": [7],
  "clip.expiry.deletedAt": ["10:48"],
  "clip.expiry.endsAt": ["11:33"],
  "clip.devices.count": [3],
  "clip.transfer.sendTo": ["Safari · iPhone"],
  "clip.transfer.noRouteBody": ["10 MB"],
  "clip.transfer.inviting": ["Safari · iPhone"],
  "clip.transfer.comparing": ["Safari · iPhone"],
  "clip.transfer.sending": ["Safari · iPhone"],
  "clip.transfer.receiving": ["Safari · iPhone"],
  "clip.transfer.held": ["Safari · iPhone"],
  "clip.transfer.heldDetail": ["Safari · iPhone", 60],
  "clip.transfer.reconnectingDetail": [60],
  "clip.transfer.notUploaded": ["2.4 GB"],
  "clip.transfer.tooLargeTitle": ["film.mp4"],
  "clip.transfer.tooLargeBody": ["2.4 GB", "10 MB"],
  "clip.transfer.moreFiles": [2],
  "clip.transfer.historyTo": ["Safari · iPhone"],
  "clip.transfer.historyFrom": ["Safari · iPhone"],
  "clip.transfer.sent": ["Safari · iPhone", "2.4 GB"],
  "clip.transfer.saved": ["2.4 GB"],
  "clip.transfer.declined": ["Safari · iPhone"],
  "clip.transfer.unsupported": ["Safari · iPhone"],
  "clip.transfer.lost": ["Safari · iPhone"],
  "clip.transfer.canceledThere": ["Safari · iPhone"],
  "links.view.about": [false],
  "links.panel.on": [2],
  "links.entries.full": [2],
  "links.entries.failed": [2],
  "links.entries.discardConfirm": [2],
  "links.entries.lostWithLink": [2],
  "links.panel.of.read.numbered": [2],
  "links.panel.of.read.full": [3],
  "links.panel.of.read.overFull": [1],
  "links.panel.of.read.about": [false],
  "links.panel.of.write.numbered": [2],
  "links.panel.of.write.full": [3],
  "links.panel.of.write.overFull": [1],
  "links.panel.of.write.about": [],
  "clip.status.live": [3],
  "clip.status.liveShort": [3],
  "clip.devices.joined": ["just now"],
  "clip.devices.othersTyping": [["Chrome · Android", "Safari · iPhone"]],
  "clip.devices.arrived": ["Chrome · Android"],
  "clip.devices.departed": ["Chrome · Android"],
  "clip.text.characters": ["1,234", 1234],
  "clipCommon.sizeOf": ["300 KB", "512 KB"],
  "clipCommon.sizeOver": ["600 KB", "512 KB"],
  "clipCommon.newPassphrase.advice": [15],
  "clipCommon.newPassphrase.short": [15],
  "clip.files.dropHint": [10, "50 MB"],
  "clip.files.uploadFailed": ["Offline"],
  "clip.files.uploading": ["a.txt"],
  "clip.files.truncated": ["64 KB"],
  "clip.files.deletedAfter": [7],
  "clip.files.full": [10],
  "clip.files.kinds.image": ["PNG"],
  "clip.files.kinds.video": ["MP4"],
  "clip.files.kinds.audio": ["MP3"],
  "clip.files.kinds.document": [""],
  "clip.files.kinds.archive": ["ZIP"],
  "clip.files.kinds.text": [""],
  "clip.files.kinds.other": [""],
  "clip.files.showAll": [7],
  "clip.files.jump": ["2 files attached"],
  "clip.files.jumpAttached": [2],
  "clip.files.jumpUploading": ["37%"],
  "clip.files.jumpMoving": ["42%"],
  "clip.files.jumpFailed": [1],
  "clip.unsaved.refused": ["Refused."],
  "clipCommon.pastedAsFile": ["text.json", 512 * 1024],
  "clip.notice.fileExpired": [7],
  "home.create.tooLarge": [512 * 1024, true],
  "home.shared.files": [3],
  "home.shared.notAdded": ["Skipped a.mp4: files can be up to 10 MB."],
  "home.shared.tooLarge": [128 * 1024 * 1024],
  "clip.text.tooLarge": [512 * 1024, true],
  "site.title": ["Acme Paste", true],
  "home.intro": [true],
  "home.steps.items.0.body": [{ files: true, liveSync: true }],
  "home.steps.items.1.body": [{ files: true, liveSync: true }],
  "home.steps.items.2.body": [{ files: true, liveSync: false }],
  "home.create.placeholder": [true],
  "clip.text.placeholder": [true],
  "clip.text.headingLevel": [2],
  "clip.unsaved.tooLarge": [512 * 1024],
  "clip.status.liveSyncFullHint": [10],
  "clip.notice.attachedKeptEdits": ["text.json"],
  "clipCommon.movedToFile": ["text.json"],
  "clip.notice.removedUnstorable": [2],
  "api.failed": [400],
  "api.storageRefused": [503],
};

/** Every entry of a catalog with its path, as words: entries that take arguments are called. */
function entries(node: unknown, path: string[] = []): [string, string][] {
  const at = path.join(".");
  if (typeof node === "string") return [[at, node]];
  if (typeof node === "function") {
    const args = SAMPLES[at];
    if (!args) throw new Error(`No sample arguments for ${at}`);
    return [[at, (node as (...a: unknown[]) => unknown)(...args) as string]];
  }
  if (Array.isArray(node)) return node.flatMap((item, i) => entries(item, [...path, String(i)]));
  return Object.entries(node as object).flatMap(([key, value]) => entries(value, [...path, key]));
}

describe("catalogs", () => {
  const english = new Map(entries(MESSAGES.en));

  it.each(LOCALES)("%s has words for every entry", (locale) => {
    const words = entries(MESSAGES[locale]);
    expect(words.map(([at]) => at)).toEqual([...english.keys()]);
    for (const [at, text] of words) expect(text.trim(), at).not.toBe("");
  });

  it("puts what each entry is given into its words, in every language", () => {
    for (const locale of LOCALES) {
      for (const [at, text] of entries(MESSAGES[locale])) {
        for (const arg of SAMPLES[at]?.filter((a) => typeof a === "string") ?? []) {
          expect(text, `${locale} ${at}`).toContain(arg);
        }
      }
    }
  });

  it("keeps every {placeholder} the page fills with an element, in every language", () => {
    const placeholders = (text = "") => (text.match(/\{\w+\}/g) ?? []).sort();
    for (const locale of LOCALES) {
      for (const [at, text] of entries(MESSAGES[locale])) {
        expect(placeholders(text), `${locale} ${at}`).toEqual(placeholders(english.get(at)));
      }
    }
  });

  it("translates the words, not just the keys", () => {
    const same = entries(MESSAGES.vi).filter(([at, text]) => english.get(at) === text);
    expect(same.map(([at]) => at)).toEqual([]);
  });
});

describe("English words for a site's counts", () => {
  const { en } = MESSAGES;
  it.each<[string, (n: number) => string, string, string]>([
    ["days kept", en.clip.expiry.keptWhileUsedHint, "after 1 day without", "after 3 days without"],
    ["days unused", en.home.create.unused, "after 1 day unused", "after 3 days unused"],
    ["days a file lasted", en.clip.files.deletedAfter, "after 1 day", "after 3 days"],
    ["days a file lasted, told", en.clip.notice.fileExpired, "1 day after", "3 days after"],
    [
      "devices syncing",
      en.clip.status.liveSyncFullHint,
      "1 device is already",
      "3 devices are already",
    ],
    ["files", (n) => en.clip.files.dropHint(n, "1 MB"), "up to 1 file,", "up to 3 files,"],
  ])("say one of %s in the singular", (_, words, one, many) => {
    expect(words(1)).toContain(one);
    expect(words(3)).toContain(many);
  });
});

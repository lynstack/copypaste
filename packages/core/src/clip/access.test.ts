import { describe, expect, it } from "vitest";
import {
  canDo,
  channelLinks,
  canDoWithKey,
  DENIED_CODE,
  deniedCode,
  type ClipAction,
  type ClipKind,
  type RefusableAction,
  type Requester,
  type LinkKind,
  LINK_KINDS,
  READING_LINK_KINDS,
  RENEWING_LINK_KINDS,
} from "./access.ts";
import type { RefusalCode } from "./refusal.ts";

const KINDS = {
  none: null,
  normal: { burnAfterRead: false, encrypted: false },
  burn: { burnAfterRead: true, encrypted: false },
  encrypted: { burnAfterRead: false, encrypted: true },
  encryptedBurn: { burnAfterRead: true, encrypted: true },
} satisfies Record<string, ClipKind | null>;
type Kind = keyof typeof KINDS;

/** Each requester, in the order a row of `ALLOWED` gives them. */
const REQUESTERS: [string, Requester][] = [
  ["a stranger", { owner: false, provesKey: false }],
  ["a stranger with the key", { owner: false, provesKey: true }],
  ["the creator", { owner: true, provesKey: false }],
  ["the creator with the key", { owner: true, provesKey: true }],
  ["a read-only link's holder", { owner: false, provesKey: false, link: "read" }],
  ["a write-only link's holder", { owner: false, provesKey: false, link: "write" }],
];

/**
 * Whether `canDo` allows each action, on each kind of clip, to each requester of `REQUESTERS`, in
 * its order: "Y" allowed, "-" denied. The key's proof changes nothing on an unencrypted clip; a
 * link grants its own actions on a clip that doesn't burn, encrypted or not.
 */
const ALLOWED: Record<ClipAction, Record<Kind, string>> = {
  edit: {
    none: "------",
    normal: "YYYY--",
    burn: "--YY--",
    encrypted: "-Y-Y--",
    encryptedBurn: "---Y--",
  },
  extend: {
    none: "------",
    normal: "YYYY--",
    burn: "--YY--",
    encrypted: "-YYY--",
    encryptedBurn: "--YY--",
  },
  delete: {
    none: "------",
    normal: "YYYY--",
    burn: "--YY--",
    encrypted: "-YYY--",
    encryptedBurn: "--YY--",
  },
  attachFiles: {
    none: "------",
    normal: "YYYY--",
    burn: "--YY--",
    encrypted: "-Y-Y--",
    encryptedBurn: "---Y--",
  },
  readText: {
    none: "------",
    normal: "YYYYY-",
    burn: "--YY--",
    encrypted: "-Y-YY-",
    encryptedBurn: "---Y--",
  },
  readFiles: {
    none: "------",
    normal: "YYYYY-",
    burn: "--YY--",
    encrypted: "-Y-YY-",
    encryptedBurn: "---Y--",
  },
  readLinks: {
    none: "------",
    normal: "YYYY--",
    burn: "--YY--",
    encrypted: "-Y-Y--",
    encryptedBurn: "---Y--",
  },
  liveSync: {
    none: "YYYY--",
    normal: "YYYY--",
    burn: "--YY--",
    encrypted: "-Y-Y--",
    encryptedBurn: "---Y--",
  },
  followLive: {
    none: "YYYY--",
    normal: "YYYYY-",
    burn: "--YY--",
    encrypted: "-Y-YY-",
    encryptedBurn: "---Y--",
  },
  sendEntries: {
    none: "------",
    normal: "YYYY-Y",
    burn: "--YY--",
    encrypted: "-Y-Y-Y",
    encryptedBurn: "---Y--",
  },
  manageLinks: {
    none: "------",
    normal: "--YY--",
    burn: "------",
    encrypted: "---Y--",
    encryptedBurn: "------",
  },
  reveal: {
    none: "------",
    normal: "YYYY--",
    burn: "YYYY--",
    encrypted: "-Y-Y--",
    encryptedBurn: "-Y-Y--",
  },
  changeBurn: {
    none: "------",
    normal: "--YY--",
    burn: "--YY--",
    encrypted: "--YY--",
    encryptedBurn: "--YY--",
  },
  changeEncryption: {
    none: "------",
    normal: "--YY--",
    burn: "--YY--",
    encrypted: "---Y--",
    encryptedBurn: "---Y--",
  },
  changeLifetime: {
    none: "------",
    normal: "--YY--",
    burn: "--YY--",
    encrypted: "--YY--",
    encryptedBurn: "--YY--",
  },
};

const CASES = Object.entries(ALLOWED).flatMap(([action, byKind]) =>
  Object.entries(byKind).flatMap(([kind, row]) =>
    REQUESTERS.map(([who, requester], i) => ({
      action: action as ClipAction,
      kind: kind as Kind,
      who,
      requester,
      allowed: row[i] === "Y",
    })),
  ),
);

describe("clip access", () => {
  it("names every requester of every kind of clip for every action", () => {
    expect(CASES).toHaveLength(15 * 5 * 6);
  });

  it.each(CASES)("$action on $kind, by $who: $allowed", ({ action, kind, requester, allowed }) => {
    expect(canDo(action, KINDS[kind], requester)).toBe(allowed);
  });
});

describe("the refusal of a denied action", () => {
  const stranger = { owner: false, provesKey: false };
  const creator = { owner: true, provesKey: false };
  const keyHolder = { owner: false, provesKey: true };
  const reader = { owner: false, provesKey: false, link: "read" } as const;
  const writer = { owner: false, provesKey: false, link: "write" } as const;

  // [case, action, clip, requester, the code it is refused with]
  it.each<[string, RefusableAction, Kind, Requester, RefusalCode]>([
    ["a stranger's edit of an encrypted clip", "edit", "encrypted", stranger, "keyRequired"],
    ["the creator's edit of an encrypted clip", "edit", "encrypted", creator, "keyRequired"],
    ["a stranger's live sync on one", "liveSync", "encrypted", stranger, "keyRequired"],
    ["a stranger's reveal of one", "reveal", "encryptedBurn", stranger, "keyRequired"],
    [
      "the creator's change of encryption of one",
      "changeEncryption",
      "encrypted",
      creator,
      "keyRequired",
    ],
    // Told nothing of burning without the key: refused as if it didn't burn.
    ["a stranger's edit of one that burns", "edit", "encryptedBurn", stranger, "keyRequired"],
    ["a stranger's delete of one that burns", "delete", "encryptedBurn", stranger, "keyRequired"],
    // The key wouldn't let it: the refusal says why it is denied whatever the key.
    ["a key holder's edit of one that burns", "edit", "encryptedBurn", keyHolder, "deniedEdit"],
    [
      "a stranger's change of encryption of one",
      "changeEncryption",
      "encrypted",
      stranger,
      "deniedChangeEncryption",
    ],
    [
      "a key holder's change of its burn setting",
      "changeBurn",
      "encrypted",
      keyHolder,
      "deniedChangeBurn",
    ],
    ["a stranger's edit of a burn-after-read clip", "edit", "burn", stranger, "deniedEdit"],
    [
      "a stranger's change of encryption of a normal clip",
      "changeEncryption",
      "normal",
      stranger,
      "deniedChangeEncryption",
    ],
    ["a reveal of no clip", "reveal", "none", stranger, "notFound"],
    // A link grants only its own actions, whatever key its holder could prove: refused as such.
    ["a read-only link's edit of a clip", "edit", "normal", reader, "deniedByLink"],
    ["a read-only link's edit of an encrypted one", "edit", "encrypted", reader, "deniedByLink"],
    ["a write-only link's read of its files", "readFiles", "normal", writer, "deniedByLink"],
    ["a read-only link's read of its links", "readLinks", "normal", reader, "deniedByLink"],
    ["a read-only link's live sync", "liveSync", "normal", reader, "deniedByLink"],
    ["a read-only link's links", "manageLinks", "normal", reader, "deniedByLink"],
    [
      "the creator's links of a clip that burns",
      "manageLinks",
      "burn",
      creator,
      "deniedManageLinks",
    ],
    ["a stranger's links of a clip", "manageLinks", "normal", stranger, "deniedManageLinks"],
    ["the creator's links of an encrypted one", "manageLinks", "encrypted", creator, "keyRequired"],
    ["an edit of no clip", "edit", "none", creator, "deniedEdit"],
  ])("%s: %s", (_, action, kind, requester, code) => {
    expect(canDo(action, KINDS[kind], requester)).toBe(false);
    expect(deniedCode(action, KINDS[kind], requester)).toBe(code);
  });
});

describe("what a requester proving none of an encrypted clip's key is told", () => {
  const ACTIONS = Object.keys(DENIED_CODE) as RefusableAction[];
  const WITHOUT_KEY: [string, Requester][] = [
    ["a stranger", { owner: false, provesKey: false }],
    ["the creator", { owner: true, provesKey: false }],
  ];

  it.each(ACTIONS.flatMap((action) => WITHOUT_KEY.map(([who, r]) => [action, who, r] as const)))(
    "%s by %s: the same whether the clip burns",
    (action, _, requester) => {
      const told = (kind: Kind) => ({
        may: canDo(action, KINDS[kind], requester),
        withKey: canDoWithKey(action, KINDS[kind], requester),
        refusal: deniedCode(action, KINDS[kind], requester),
      });
      expect(told("encryptedBurn")).toEqual(told("encrypted"));
    },
  );

  it("is told of burning once proving the key", () => {
    const keyHolder = { owner: false, provesKey: true };
    expect(canDoWithKey("liveSync", KINDS.encryptedBurn, keyHolder)).toBe(false);
    expect(canDoWithKey("liveSync", KINDS.encrypted, keyHolder)).toBe(true);
  });

  it("grants a link's holder only what its link does, whatever key it could prove", () => {
    const reader = { owner: false, provesKey: false, link: "read" } as const;
    expect(canDoWithKey("readText", KINDS.encryptedBurn, reader)).toBe(false);
    expect(canDoWithKey("readText", KINDS.encrypted, reader)).toBe(true);
    expect(canDoWithKey("edit", KINDS.encrypted, reader)).toBe(false);
  });
});

describe("channelLinks", () => {
  it("keeps the links whose holders follow the clip live: read-only ones, never write-only", () => {
    const links = [
      { id: "r", kind: "read" as const },
      { id: "w", kind: "write" as const },
    ];
    expect(channelLinks(links).map((l) => l.id)).toEqual(["r"]);
    for (const kind of LINK_KINDS) {
      const follows = canDo(
        "followLive",
        { burnAfterRead: false, encrypted: false },
        {
          owner: false,
          provesKey: false,
          link: kind,
        },
      );
      expect(channelLinks([{ kind }])).toHaveLength(follows ? 1 : 0);
    }
  });
});

describe("RENEWING_LINK_KINDS", () => {
  it("names the kinds whose holders read the clip, using it; never those that only send", () => {
    expect(RENEWING_LINK_KINDS).toEqual(["read"]);
  });
});

describe("READING_LINK_KINDS", () => {
  it("names the kinds whose holders may read the text, and only those", () => {
    const readsText = (link: LinkKind) =>
      canDo(
        "readText",
        { burnAfterRead: false, encrypted: true },
        {
          owner: false,
          provesKey: false,
          link,
        },
      );
    expect(READING_LINK_KINDS).toEqual(["read"]);
    expect(READING_LINK_KINDS).toEqual(LINK_KINDS.filter(readsText));
  });
});

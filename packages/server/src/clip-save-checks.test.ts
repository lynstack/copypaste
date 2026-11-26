import { describe, expect, it } from "vitest";
import { checkUpdate, refusedAsBehind } from "./clip-save-checks.ts";
import { clipRow } from "./test/clip-fixtures.ts";
import { withoutText } from "./test/clip-read-shapes.ts";

describe("checkUpdate", () => {
  const clip = withoutText(clipRow({ version: 5 }));

  it("finds a whole save over a version the clip moved past behind it", () => {
    const body = { mustExist: true, content: "new", baseVersion: 4, keyCheck: null };
    expect(checkUpdate(clip, body, true)).toBe("behind");
  });

  it("lets an update merge over a version the clip moved past", () => {
    const body = {
      mustExist: true,
      update: "dQ==",
      baseVersion: 4,
      baseCreatedAt: clip.created_at,
      expectSalt: clip.salt,
      keyCheck: null,
    };
    expect(checkUpdate(clip, body, true)).toBeUndefined();
  });
});

describe("refusedAsBehind", () => {
  it("refuses a save to a clip gone meanwhile as stale, with nothing to catch up from", () => {
    const body = { baseCreatedAt: clipRow().created_at, expectSalt: null };
    const refusal = refusedAsBehind(null, body, true);
    expect(refusal.code).toBe("stale");
    expect(refusal.details).toEqual({});
  });
});

import { describe, expect, it } from "vitest";
import { checkUpdate, refusedAsBehind } from "./clip-save-checks.ts";
import { clipRow } from "./test/clip-fixtures.ts";
import { withoutText } from "./test/clip-read-shapes.ts";

const CREATOR = { owner: true, provesKey: false };

describe("checkUpdate", () => {
  const clip = withoutText(clipRow({ version: 5 }));

  it("finds a whole save over a version the clip moved past behind it", () => {
    const body = { mustExist: true, content: "new", baseVersion: 4 };
    expect(checkUpdate(clip, body, CREATOR)).toBe("behind");
  });

  it("lets an update merge over a version the clip moved past", () => {
    const body = {
      mustExist: true,
      update: "dQ==",
      baseVersion: 4,
      baseCreatedAt: clip.created_at,
      expectKeyId: clip.key_id,
    };
    expect(checkUpdate(clip, body, CREATOR)).toBeUndefined();
  });
});

describe("refusedAsBehind", () => {
  it("refuses a save to a clip gone meanwhile as stale, with nothing to catch up from", () => {
    const body = { baseCreatedAt: clipRow().created_at, expectKeyId: null };
    const refusal = refusedAsBehind(null, body, CREATOR);
    expect(refusal.code).toBe("stale");
    expect(refusal.details).toEqual({});
  });
});

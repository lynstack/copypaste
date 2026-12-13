// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ShowingPage, TabTransfers } from "./tab-transfers";
import { useTabTransfers } from "./use-tab-transfers";

/** The tab's transfers as the hook drives them: each page that shows the clip, in turn. */
function tabTransfers() {
  const shown: ShowingPage[] = [];
  const transfers = {
    show: (page: ShowingPage) => {
      shown.push(page);
      return () => {};
    },
    present: () => {},
    subscribe: () => () => {},
    list: [],
    history: [],
  } as unknown as TabTransfers;
  return { transfers, shown };
}

const clipOf = (createdAt: string, expiresAt: string | null, encrypted: boolean) => ({
  createdAt,
  expiresAt,
  encrypted,
});
const page = (joined: string | null, shown: ReturnType<typeof clipOf> | null) => ({
  joined,
  shown,
  presenceKey: "me",
  send: () => true,
  key: null,
  keptDays: 7,
  deviceName: () => null,
  live: true,
  present: [],
});

describe("useTabTransfers", () => {
  it("carries the transfers of the clip shown once its channel was joined for that clip", () => {
    const { transfers, shown } = tabTransfers();
    const older = clipOf("c1", "2026-01-01T00:00:00.000Z", false);
    const newer = clipOf("c2", null, true);
    const { rerender } = renderHook((p) => useTabTransfers(transfers, p), {
      initialProps: page("c1", older),
    });
    // The page shows the clip that replaced it; the channel is still the old one's.
    rerender(page("c1", newer));
    expect(shown.map(({ clip, expiresAt, encrypted }) => [clip, expiresAt, encrypted])).toEqual([
      ["c1", "2026-01-01T00:00:00.000Z", false],
    ]);
    rerender(page("c2", newer));
    expect(shown.map(({ clip, expiresAt, encrypted }) => [clip, expiresAt, encrypted])).toEqual([
      ["c1", "2026-01-01T00:00:00.000Z", false],
      ["c2", null, true],
    ]);
  });

  it.each([
    ["no channel joined", page(null, clipOf("c1", null, false))],
    ["no clip shown", page("c1", null)],
  ])("carries none with %s", (_, props) => {
    const { transfers, shown } = tabTransfers();
    renderHook(() => useTabTransfers(transfers, props));
    expect(shown).toEqual([]);
  });
});

import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "#/shared/i18n";
import { useLiveSyncBack } from "./live-sync-status";

describe("useLiveSyncBack on the server", () => {
  it("draws the time alone, as it knows no reader's day", () => {
    vi.stubEnv("TZ", "Asia/Ho_Chi_Minh");
    vi.useFakeTimers({ now: new Date("2026-12-11T20:00:00+07:00") });
    const Back = () => useLiveSyncBack(Date.parse("2026-12-11T20:00:00+07:00"));
    const drawn = renderToString(
      <LocaleProvider locale="vi">
        <Back />
      </LocaleProvider>,
    );
    expect(drawn).toBe("07:00");
  });
});

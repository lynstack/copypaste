// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { noteServerDate } from "#/shared/lib";
import { Countdown } from "./countdown";

const MIN = 60_000;

/** Tells the server clock it is `aheadMs` ahead of this device. */
function serverAhead(aheadMs: number) {
  const now = Date.now();
  noteServerDate(new Date(now + aheadMs - 500).toUTCString(), now, now);
}

afterEach(() => serverAhead(0));

describe("Countdown", () => {
  it("counts down on the server's clock, not this device's", () => {
    serverAhead(15 * MIN); // this device runs 15 minutes slow
    const onExpire = vi.fn();
    render(
      <Countdown expiresAt={new Date(Date.now() + 10 * MIN).toISOString()} onExpire={onExpire} />,
    );
    expect(onExpire).toHaveBeenCalled();
  });

  it("doesn't end early on a device whose clock runs fast", () => {
    serverAhead(-15 * MIN);
    const onExpire = vi.fn();
    const { container } = render(
      <Countdown expiresAt={new Date(Date.now() - 10 * MIN).toISOString()} onExpire={onExpire} />,
    );
    expect(onExpire).not.toHaveBeenCalled();
    expect(container.textContent).toMatch(/^[45]:\d\d$/);
  });
});

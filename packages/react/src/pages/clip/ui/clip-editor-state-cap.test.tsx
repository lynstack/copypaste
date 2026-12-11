// @vitest-environment jsdom
import "../test/mock-clip-modules";
import type { SiteLimits } from "@copypaste/core/limits";
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { describe, expect, it, vi } from "vitest";
import type * as SharedConfig from "#/shared/config";
import { eventually, openTab, setupClipEditorTests } from "../test/clip-editor-tabs";
import { siteFailsToTell, siteTells } from "../test/fake-api";
import { serverContent } from "../test/fake-server-text";
import { world } from "../test/fake-world";

/** The site's limits once its operator lowered them: the text still fits, its state doesn't. */
const LOWERED = { ...TEST_SITE_LIMITS, maxTextBytes: TEST_SITE_LIMITS.maxTextBytes / 2 };

// A cap a few words pass on the lowered site alone, for the page and its fake server alike.
vi.mock("#/shared/config", async (importOriginal) => {
  const capOf = ({ maxTextBytes }: Pick<SiteLimits, "maxTextBytes">) =>
    maxTextBytes === LOWERED.maxTextBytes ? 60 : 1_000_000;
  return {
    ...(await importOriginal<typeof SharedConfig>()),
    maxCrdtStateBytes: capOf,
    maxStoredCrdtStateBytes: capOf,
  };
});

setupClipEditorTests();

// Typed in place of the clip's text, which deletes words it stores: a whole save, not an append.
const long = "a text long enough that its doc passes the lowered site's cap on a state";

describe("ClipEditor whose site lowered its cap on a state after the tab learned it", () => {
  it("saves the text without its state once the server refused it", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    siteTells(LOWERED);
    a.type(long);
    await eventually(() => expect(serverContent()).toBe(long));
    expect(world.clip?.state).toBeNull();
    expect(world.bodies.map((body) => "state" in body && body.state !== undefined)).toEqual([
      true,
      false,
    ]);
  });

  it("saves it so too when the tab can't learn the new limits", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    siteTells(LOWERED);
    siteFailsToTell();
    a.type(long);
    await eventually(() => expect(serverContent()).toBe(long));
    expect(world.saveAttempts).toBe(2);
  });

  it("creates a clip without its state once the server refused it", async () => {
    world.clip = null;
    const a = openTab();
    await a.findText(/not saved yet/i);
    siteTells(LOWERED);
    a.type(long);
    await eventually(() => expect(serverContent()).toBe(long));
    expect(world.clip).toMatchObject({ state: null });
  });

  it("turns encryption on without the state once the server refused it", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    a.type(long);
    await eventually(() => expect(serverContent()).toBe(long));
    siteTells(LOWERED);
    await a.encrypt("s3cret");
    await eventually(() => expect(world.clip?.encrypted).toBe(true));
    expect(world.rekeys.map((body) => body.state !== undefined)).toEqual([true, false]);
    expect(a.text()).toBe(long);
  });
});

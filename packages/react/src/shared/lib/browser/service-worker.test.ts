import { describe, expect, it, vi } from "vitest";
import { registerServiceWorker } from "./service-worker";

/** A worker that tells its listeners of each state it is moved to. */
function changingWorker(state: string) {
  const listeners: (() => void)[] = [];
  return {
    state,
    addEventListener: (type: string, listener: () => void) => {
      if (type === "statechange") listeners.push(listener);
    },
    moveTo(next: string) {
      this.state = next;
      listeners.forEach((listener) => listener());
    },
  };
}

/** A browser whose registrations resolve to `registration`, or reject with it. */
function withServiceWorker(registration: object | Error) {
  const register = vi.fn(async (_script: string, _options: { scope: string }) => {
    if (registration instanceof Error) throw registration;
    return registration;
  });
  vi.stubGlobal("navigator", { serviceWorker: { register } });
  return register;
}

/** Lets the registration's promises settle, so the worker's listener is in place. */
const settled = () => new Promise((resolve) => setTimeout(resolve));

describe("registerServiceWorker", () => {
  it("registers the script for the scope alone, resolving to its active worker", async () => {
    const active = { state: "activated" };
    const register = withServiceWorker({ active, installing: null, waiting: null });
    await expect(registerServiceWorker("/a/worker.js", "/a/folder/")).resolves.toBe(active);
    expect(register).toHaveBeenCalledExactlyOnceWith("/a/worker.js", { scope: "/a/folder/" });
  });

  it.each(["installing", "waiting"] as const)(
    "waits for a worker %s to be active",
    async (stage) => {
      const coming = changingWorker(stage === "installing" ? "installing" : "installed");
      withServiceWorker({ active: null, installing: null, waiting: null, [stage]: coming });
      const registering = registerServiceWorker("/worker.js", "/folder/");
      let result: unknown = "pending";
      void registering.then((worker) => (result = worker));
      await settled();
      coming.moveTo("activating");
      await settled();
      expect(result).toBe("pending");
      coming.moveTo("activated");
      await expect(registering).resolves.toBe(coming);
    },
  );

  it("resolves null when the worker being installed is given up", async () => {
    const coming = changingWorker("installing");
    withServiceWorker({ active: null, installing: coming, waiting: null });
    const registering = registerServiceWorker("/worker.js", "/folder/");
    await settled();
    coming.moveTo("redundant");
    await expect(registering).resolves.toBeNull();
  });

  it.each([
    ["the browser has no service workers", () => vi.stubGlobal("navigator", {})],
    [
      "the browser refuses the worker",
      () => withServiceWorker(new DOMException("Refused", "SecurityError")),
    ],
    [
      "the registration has no worker",
      () => withServiceWorker({ active: null, installing: null, waiting: null }),
    ],
  ])("resolves null when %s", async (_, browser) => {
    browser();
    await expect(registerServiceWorker("/worker.js", "/folder/")).resolves.toBeNull();
  });
});

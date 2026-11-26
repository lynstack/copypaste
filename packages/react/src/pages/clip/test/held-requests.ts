import { act } from "@testing-library/react";
import { vi } from "vitest";
import { api, type ApiError } from "#/shared/api";
import { world } from "./fake-world";

// Requests the ClipEditor tests hold on their way, to act while they have not arrived.

/**
 * Lets `release` go, and everything it sets off that is due now (the fake server's answers, on
 * 0 ms timers, and what the page does with them) land inside act: left to land after it, the
 * page would render outside act, where an effect's focus on a hidden page nests act (user-event's
 * focus patch) inside React's own work.
 */
const releaseInAct = (release: () => void) =>
  act(async () => {
    release();
    await vi.advanceTimersByTimeAsync(0);
  });

/**
 * Holds the next append until the returned function sends it on, or fails it with `fail`
 * then, without sending it, and lets what it sets off land (`releaseInAct`).
 */
export function holdNextAppend(fail?: ApiError) {
  const send = api.append.bind(api);
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  vi.spyOn(api, "append").mockImplementationOnce(async (...args) => {
    await held;
    if (fail) throw fail;
    return send(...args);
  });
  return () => releaseInAct(release);
}

/** A gate of the fake world: while set, the requests it names wait for it. */
type Gate = {
  [K in keyof typeof world]: K extends `${string}Gate` ? K : never;
}[keyof typeof world];

/**
 * Holds what waits on `gate` until the returned function lets it through, and what it sets off
 * land (`releaseInAct`). The gate is unset then, unless another was set in its place.
 */
export function holdAt(gate: Gate) {
  let open!: () => void;
  const held = new Promise<void>((resolve) => (open = resolve));
  world[gate] = held;
  return () =>
    releaseInAct(() => {
      if (world[gate] === held) world[gate] = null;
      open();
    });
}

/**
 * Holds what `kind` names by `marker` (a save, `slow`, or decrypting, `decryptHold`) until the
 * returned function lets it through, and what it sets off land (`releaseInAct`).
 */
export function holdMarked(kind: "slow" | "decryptHold", marker: string) {
  let release!: () => void;
  world[kind] = { marker, until: new Promise<void>((resolve) => (release = resolve)) };
  return () => releaseInAct(release);
}

/**
 * Holds every upload until `release` sends them on, and lets what they set off land
 * (`releaseInAct`); `uploads` counts the uploads started.
 */
export function holdUploads() {
  const send = api.uploadFile.bind(api);
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  const uploads = vi.spyOn(api, "uploadFile").mockImplementation(async (...args) => {
    await held;
    return send(...args);
  });
  return { uploads, release: () => releaseInAct(release) };
}

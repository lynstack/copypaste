import { LoggableError } from "@copypaste/logger/exception";
import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { optional, readSettings, required, TEXT } from "./read-settings.ts";
import { fixed, type Source } from "./source.ts";

const PORT = v.pipe(v.string(), v.regex(/^\d+$/, "must be a number"), v.transform(Number));
const named = (label: string, value?: string): Source => ({ read: () => ({ value, label }) });

describe("readSettings", () => {
  it("reads a setting that must be set, and one that may not be", () => {
    const values = readSettings({
      name: required(named("NAME", "app"), TEXT),
      port: optional(named("PORT", "27100"), PORT),
    });
    expect(values).toEqual({ name: "app", port: 27100 });
  });

  it.each([undefined, ""])("reads an optional setting %j as null", (value) => {
    expect(readSettings({ port: optional(named("PORT", value), PORT) })).toEqual({ port: null });
  });

  it.each([undefined, ""])("names a required setting %j as missing", (value) => {
    expect(() => readSettings({ name: required(named("NAME", value), TEXT) })).toThrow(
      /^Missing NAME$/,
    );
  });

  it("names each problem once, by the setting's name before its rule's words", () => {
    expect(() =>
      readSettings({
        a: required(named("A"), TEXT),
        b: required(named("A"), TEXT),
        port: optional(named("PORT", "x"), PORT),
      }),
    ).toThrow(/^Missing A; PORT must be a number$/);
  });

  it("throws an error a log line carries, which names the setting", () => {
    const read = () => readSettings({ port: optional(named("PORT", "x"), PORT) });
    expect(read).toThrow(LoggableError);
  });

  it("says a check without words of its own finds the value malformed, never quoting it", () => {
    // Valibot's own message would be: Invalid regex: Received "hunter2"
    const bare = v.pipe(v.string(), v.regex(/^\d+$/));
    expect(() => readSettings({ pin: required(named("PIN", "hunter2"), bare) })).toThrow(
      /^PIN is malformed$/,
    );
  });

  it("names a value the config sets itself by the setting's key", () => {
    expect(() => readSettings({ port: required(fixed("x"), PORT) })).toThrow(
      /^port must be a number$/,
    );
  });
});

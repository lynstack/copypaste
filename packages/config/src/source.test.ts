import { describe, expect, it, vi } from "vitest";
import { env, firstSet, fixed } from "./source.ts";
import { withoutProcess } from "../test/without-process.ts";

describe("env", () => {
  it("reads the variable each time, named by it", () => {
    const source = env("NAME");
    vi.stubEnv("NAME", "one");
    expect(source.read()).toEqual({ value: "one", label: "NAME" });
    vi.stubEnv("NAME", undefined);
    expect(source.read()).toEqual({ value: undefined, label: "NAME" });
  });

  it("turns a set value into the setting's form, leaving an unset or empty one", () => {
    const source = env("HOST", (host) => `https://${host}`);
    vi.stubEnv("HOST", "paste.example");
    expect(source.read().value).toBe("https://paste.example");
    vi.stubEnv("HOST", "");
    expect(source.read().value).toBe("");
  });

  it("reads none where there is no process, as in a browser", () => {
    expect(withoutProcess(() => env("NAME").read())).toEqual({ value: undefined, label: "NAME" });
  });
});

describe("firstSet", () => {
  it("reads the first source set, by its name, else the first", () => {
    const source = firstSet(env("A"), env("B"), fixed("default"));
    vi.stubEnv("A", "");
    vi.stubEnv("B", "b");
    expect(source.read()).toEqual({ value: "b", label: "B" });
    vi.stubEnv("A", "a");
    expect(source.read()).toEqual({ value: "a", label: "A" });
    vi.stubEnv("A", "");
    vi.stubEnv("B", "");
    expect(source.read()).toEqual({ value: "default", label: null });
    expect(firstSet(env("A"), env("B")).read()).toEqual({ value: "", label: "A" });
  });
});

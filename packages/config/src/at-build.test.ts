import { describe, expect, it, vi } from "vitest";
import { atBuild, writtenAtBuild } from "./at-build.ts";
import { env } from "./source.ts";
import { stubBuild } from "../test/stub-build.ts";
import { withoutProcess } from "../test/without-process.ts";

describe("atBuild", () => {
  it("reads what the build wrote in, else the source", () => {
    const source = atBuild("basePath", env("COPYPASTE_BASE_PATH"));
    vi.stubEnv("COPYPASTE_BASE_PATH", "/now");
    expect(source.read()).toEqual({ value: "/now", label: "COPYPASTE_BASE_PATH" });
    vi.stubEnv("COPYPASTE_BASE_PATH", "/then");
    stubBuild(writtenAtBuild({ basePath: env("COPYPASTE_BASE_PATH") }, []));
    vi.stubEnv("COPYPASTE_BASE_PATH", "/now");
    expect(source.read()).toEqual({
      value: "/then",
      label: "COPYPASTE_BASE_PATH",
      writtenAtBuild: true,
    });
  });

  it.each([
    ["server", { value: "/then", label: "COPYPASTE_BASE_PATH", writtenAtBuild: true }],
    ["browser", { value: "/now", label: "COPYPASTE_BASE_PATH" }],
  ] as const)(
    "writes a setting not public into the server's code alone: the %s's reads %j",
    (bundle, read) => {
      vi.stubEnv("COPYPASTE_BASE_PATH", "/then");
      const defines = writtenAtBuild({ basePath: env("COPYPASTE_BASE_PATH") }, []);
      vi.stubEnv("COPYPASTE_BASE_PATH", "/now");
      stubBuild(defines, bundle);
      expect(atBuild("basePath", env("COPYPASTE_BASE_PATH")).read()).toEqual(read);
    },
  );

  it("writes a public setting into every bundle, the browser's too", () => {
    vi.stubEnv("COPYPASTE_BASE_PATH", "/then");
    const defines = writtenAtBuild({ basePath: env("COPYPASTE_BASE_PATH") }, ["basePath"]);
    vi.stubEnv("COPYPASTE_BASE_PATH", "/now");
    stubBuild(defines, "browser");
    expect(atBuild("basePath", env("COPYPASTE_BASE_PATH")).read()).toEqual({
      value: "/then",
      label: "COPYPASTE_BASE_PATH",
      writtenAtBuild: true,
    });
  });

  it("reads the source where there is no process, as in a browser the build wrote nothing into", () => {
    const source = atBuild("basePath", { read: () => ({ value: "/paste", label: null }) });
    expect(withoutProcess(() => source.read())).toEqual({ value: "/paste", label: null });
  });
});

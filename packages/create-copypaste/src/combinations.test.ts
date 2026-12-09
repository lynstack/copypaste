import { defined } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import { COMBINATIONS, combinationAnswers, combinationFlags } from "./combinations.ts";
import { answeredHost, collectAnswers, type Ask } from "./create.ts";
import { planHost } from "./plan.ts";
import { standaloneHost, TEST_SPECIFIER } from "./test/selections.ts";

describe("the combinations", () => {
  it("each have a name of their own", () => {
    const names = COMBINATIONS.map(({ name }) => name);
    expect(names).toEqual([...new Set(names)]);
  });

  it.each(COMBINATIONS)("$name is a host the generator writes", ({ selection }) => {
    expect(
      planHost(standaloneHost(selection), { name: "host", specifier: TEST_SPECIFIER }).has(
        "package.json",
      ),
    ).toBe(true);
  });

  // Folder names in `pnpm test:combinations`.
  it("are named in kebab-case, and those proven by their build are the ones it builds", () => {
    for (const { name } of COMBINATIONS) expect(name).toMatch(/^[a-z]+(-[a-z]+)*$/);
    expect(COMBINATIONS.filter(({ proof }) => proof === "build").map(({ name }) => name)).toEqual([
      "supabase-on-vercel",
      "self-hosted-on-node",
      "without-live-sync",
      "without-files",
    ]);
  });

  // `pnpm test:combinations` writes each with the CLI, as a person would.
  it.each(COMBINATIONS.filter(({ proof }) => proof === "build"))(
    "$name is what the CLI writes from its flags, asking nothing",
    async (combination) => {
      const asks: Ask = async (question) => {
        throw new Error(`asked ${question.flag}`);
      };
      const answers = await collectAnswers(combinationAnswers(combination), asks, "npm");
      const host = answeredHost(answers);
      expect([host.selection, host.packageManager]).toEqual([
        combination.selection,
        combination.packageManager,
      ]);
    },
  );

  it("names each answer by its question's flag", () => {
    const onVercel = defined(COMBINATIONS.find(({ name }) => name === "supabase-on-vercel"));
    expect(combinationFlags(onVercel)).toEqual([
      "--runtime",
      "vercel",
      "--db",
      "postgrest",
      "--storage",
      "s3",
      "--realtime",
      "supabase",
      "--package-manager",
      "npm",
    ]);
  });

  it("refuses a combination of several choices of an axis, which no flags write", () => {
    const everyDriver = defined(COMBINATIONS.find(({ name }) => name === "every-driver"));
    expect(() => combinationAnswers(everyDriver)).toThrow(
      "every-driver names no single runtime: no flags write it",
    );
  });

  // apps/host-next's, which its own test compares.
  it("prove one end to end, the host of every driver", () => {
    expect(COMBINATIONS.filter(({ proof }) => proof === "e2e").map(({ name }) => name)).toEqual([
      "every-driver",
    ]);
  });
});

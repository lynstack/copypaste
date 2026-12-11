import { UNKNOWN_ADDRESS } from "@copypaste/protocol/client-address";
import { describe, expect, it } from "vitest";
import { budgetOf, readBudgetOf, uploadBudgetOf, wholeSaveBudgetOf } from "./address-budget.ts";
import { testDeps } from "./test/test-deps.ts";

const HEADER = "x-forwarded-for";
const from = (value: string | null, header = HEADER) =>
  new Request("http://test/api", { headers: value === null ? {} : { [header]: value } });

describe("budgetOf, wholeSaveBudgetOf, uploadBudgetOf and readBudgetOf", () => {
  const budgets = {
    header: HEADER,
    dailyFileBytes: 500,
    dailyClipBytes: 50,
    dailyRewriteBytes: 90,
    dailyReadBytes: 70,
    siteDailyReadBytes: 700,
  };
  const holding = testDeps({ addressBudgets: () => budgets });

  it("holds a write to its address's day of what clips store", () => {
    expect(budgetOf(holding, from("203.0.113.7"))).toEqual({
      address: "203.0.113.7",
      dailyBytes: 50,
    });
  });

  it("holds a save of the whole text to its address's day of them too", () => {
    expect(wholeSaveBudgetOf(holding, from("203.0.113.7"))).toEqual({
      address: "203.0.113.7",
      dailyBytes: 50,
      dailyRewriteBytes: 90,
    });
  });

  it("holds a read of clips' text to its address's day of reads and the site's", () => {
    expect(readBudgetOf(holding, from("203.0.113.7"))).toEqual({
      address: "203.0.113.7",
      dailyBytes: 70,
      siteDailyBytes: 700,
    });
  });

  it("holds an upload to its address's day of uploads, and its rows to that of clips", () => {
    expect(uploadBudgetOf(holding, from("203.0.113.7"))).toEqual({
      address: "203.0.113.7",
      dailyFileBytes: 500,
      dailyClipBytes: 50,
    });
  });

  it("reads the header the host names, and no other", () => {
    expect(budgetOf(holding, from("203.0.113.7", "cf-connecting-ip"))?.address).toBe(
      UNKNOWN_ADDRESS,
    );
  });

  it.each([
    ["a write, its day of what clips store unset", budgetOf, { dailyClipBytes: null }],
    [
      "a save of the whole text, both its days unset",
      wholeSaveBudgetOf,
      { dailyClipBytes: null, dailyRewriteBytes: null },
    ],
    [
      "an upload, both its days unset",
      uploadBudgetOf,
      { dailyFileBytes: null, dailyClipBytes: null },
    ],
    ["a read, its day of reads unset", readBudgetOf, { dailyReadBytes: null }],
  ] as const)("keeps no budget for %s", (_case, budgetFor, unset) => {
    const deps = testDeps({ addressBudgets: () => ({ ...budgets, ...unset }) });
    expect(budgetFor(deps, from("203.0.113.7"))).toBeNull();
  });

  it.each([
    ["a save of the whole text", wholeSaveBudgetOf, { dailyClipBytes: null }, "dailyBytes"],
    [
      "a save of the whole text",
      wholeSaveBudgetOf,
      { dailyRewriteBytes: null },
      "dailyRewriteBytes",
    ],
    ["an upload", uploadBudgetOf, { dailyFileBytes: null }, "dailyFileBytes"],
    ["an upload", uploadBudgetOf, { dailyClipBytes: null }, "dailyClipBytes"],
  ] as const)(
    "holds %s to the day set, leaving the other unset",
    (_case, budgetFor, unset, key) => {
      const deps = testDeps({ addressBudgets: () => ({ ...budgets, ...unset }) });
      expect(budgetFor(deps, from("203.0.113.7"))).toMatchObject({
        address: "203.0.113.7",
        [key]: null,
      });
    },
  );

  it.each([
    ["names no budgets", testDeps({ addressBudgets: undefined })],
    ["reads no address", testDeps({ addressBudgets: () => null })],
  ])("keeps no budget on a host that %s", (_case, deps) => {
    expect(budgetOf(deps, from("203.0.113.7"))).toBeNull();
    expect(wholeSaveBudgetOf(deps, from("203.0.113.7"))).toBeNull();
    expect(uploadBudgetOf(deps, from("203.0.113.7"))).toBeNull();
    expect(readBudgetOf(deps, from("203.0.113.7"))).toBeNull();
  });
});

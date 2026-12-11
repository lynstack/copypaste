import { describe, expect, it } from "vitest";
import {
  budgetOf,
  clientAddress,
  readBudgetOf,
  UNKNOWN_ADDRESS,
  uploadBudgetOf,
  wholeSaveBudgetOf,
} from "./address-budget.ts";
import { testDeps } from "./test/test-deps.ts";

const HEADER = "x-forwarded-for";
const from = (value: string | null, header = HEADER) =>
  new Request("http://test/api", { headers: value === null ? {} : { [header]: value } });

describe("clientAddress", () => {
  it.each([
    ["an IPv4 address", "203.0.113.7", "203.0.113.7"],
    ["an IPv6 address", "2001:db8::1", "2001:db8::1"],
    // What a client wrote comes first: the proxy's own entry is the last.
    ["the last of several entries", "198.51.100.1, 203.0.113.7", "203.0.113.7"],
    ["the last entry, without the spaces around it", "198.51.100.1 ,  203.0.113.7 ", "203.0.113.7"],
    ["an IPv4 address written as an IPv6 one", "::ffff:203.0.113.7", "203.0.113.7"],
    ["an IPv4-mapped address in capitals", "::FFFF:203.0.113.7", "203.0.113.7"],
    ["an IPv4 address with a port", "203.0.113.7:443", "203.0.113.7"],
    ["an IPv6 address in brackets", "[2001:db8::1]", "2001:db8::1"],
    ["an IPv6 address in brackets with a port", "[2001:db8::1]:443", "2001:db8::1"],
    ["an IPv4-mapped address in brackets with a port", "[::ffff:203.0.113.7]:443", "203.0.113.7"],
    ["an IPv4-mapped address of long parts", "::ffff:203.10.113.77", "203.10.113.77"],
    ["an IPv4 address of long parts with a port", "203.10.113.77:443", "203.10.113.77"],
    // An IPv6 address of its own, which only ends as a mapped one does.
    ["an IPv6 address that holds an IPv4 one", "1::ffff:203.0.113.7", "1::ffff:203.0.113.7"],
  ])("reads %s", (_case, value, address) => {
    expect(clientAddress(from(value), HEADER)).toBe(address);
  });

  it.each([
    ["no header", null],
    ["an empty header", ""],
    ["a name", "unknown"],
    ["an address with a zone, which the database takes for none", "fe80::1%eth0"],
    ["a last entry left empty", "203.0.113.7,"],
    ["a port with no address", ":443"],
    ["an IPv4 address in an unclosed bracket", "[203.0.113.7"],
    // Each would read as an address with its odd part dropped: none is one as written.
    ["text before a bracketed address", "a[::1]"],
    ["text after a bracketed address", "[::1]a"],
    ["text after a mapped address", "::ffff:203.0.113.7x"],
    ["text before an address with a port", "x203.0.113.7:443"],
    ["text after an address with a port", "203.0.113.7:443x"],
  ])("reads %s as the address every such request shares", (_case, value) => {
    expect(clientAddress(from(value), HEADER)).toBe(UNKNOWN_ADDRESS);
  });

  it("gives such requests an address the database takes, of no network a client comes from", () => {
    expect(UNKNOWN_ADDRESS).toBe("0.0.0.0");
  });

  it("reads the header the host names, and no other", () => {
    const req = from("203.0.113.7", "cf-connecting-ip");
    expect(clientAddress(req, "cf-connecting-ip")).toBe("203.0.113.7");
    expect(clientAddress(req, HEADER)).toBe(UNKNOWN_ADDRESS);
  });
});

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

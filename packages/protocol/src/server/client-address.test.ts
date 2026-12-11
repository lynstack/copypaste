import { describe, expect, it } from "vitest";
import { clientAddress, UNKNOWN_ADDRESS } from "./client-address.ts";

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
    expect(clientAddress(value)).toBe(address);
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
    expect(clientAddress(value)).toBe(UNKNOWN_ADDRESS);
  });

  it("gives such requests an address the database takes, of no network a client comes from", () => {
    expect(UNKNOWN_ADDRESS).toBe("0.0.0.0");
  });
});

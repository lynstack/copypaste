import { isIP } from "node:net";

/**
 * The address of a client whose proxy named none: one that every such client shares, so none goes
 * around what an address is held to by sending no address. It bounds nothing on a host that names
 * a header its proxy doesn't write over: a client then writes any address it likes there.
 */
export const UNKNOWN_ADDRESS = "0.0.0.0";

/** An IPv4 address a proxy wrote as an IPv6 one: the client's is the IPv4 one. */
const IPV4_MAPPED = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i;
/** An address with the port some proxies add: `203.0.113.7:443`, `[2001:db8::1]:443`. */
const WITH_PORT = /^(?:(\d+\.\d+\.\d+\.\d+)|\[([^\]]+)\]):\d+$/;

/**
 * The address the host's proxy saw a request come from: the last entry of `header`, the value of
 * the header the host names (null: not sent), which is the proxy's own where a client sent entries
 * before it, without a port, brackets or an IPv4 mapping. `UNKNOWN_ADDRESS` for a header missing
 * or holding no address, or one with a zone (`fe80::1%eth0`), which the database takes for none.
 */
export function clientAddress(header: string | null): string {
  const last = header?.split(",").at(-1)?.trim() ?? "";
  const ported = WITH_PORT.exec(last);
  const bare = ported?.[1] ?? ported?.[2] ?? last.replace(/^\[(.*)\]$/, "$1");
  const address = IPV4_MAPPED.exec(bare)?.[1] ?? bare;
  return isIP(address) === 0 || address.includes("%") ? UNKNOWN_ADDRESS : address;
}

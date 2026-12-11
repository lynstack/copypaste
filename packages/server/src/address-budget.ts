import { isIP } from "node:net";
import type {
  AddressBudget,
  ReadBudget,
  UploadBudget,
  WholeSaveBudget,
} from "@copypaste/db/queries";
import type { ServerDeps } from "./server-deps.ts";

/**
 * The address requests spend from when the host's header is missing from one or holds no
 * address: one budget they all share, so no request goes around its address's by sending none.
 * It bounds nothing on a host that names a header its proxy doesn't write over: a client then
 * writes any address it likes there.
 */
export const UNKNOWN_ADDRESS = "0.0.0.0";

/** An IPv4 address a proxy wrote as an IPv6 one: its budget is its IPv4 address's. */
const IPV4_MAPPED = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i;
/** An address with the port some proxies add: `203.0.113.7:443`, `[2001:db8::1]:443`. */
const WITH_PORT = /^(?:(\d+\.\d+\.\d+\.\d+)|\[([^\]]+)\]):\d+$/;

/**
 * The address the host's proxy saw the request come from: the last entry of `header`, which is
 * the proxy's own where a client sent entries before it, without a port, brackets or an IPv4
 * mapping. `UNKNOWN_ADDRESS` for a header missing or holding no address, or one with a zone
 * (`fe80::1%eth0`), which the database takes for none.
 */
export function clientAddress(req: Request, header: string): string {
  const last = req.headers.get(header)?.split(",").at(-1)?.trim() ?? "";
  const ported = WITH_PORT.exec(last);
  const bare = ported?.[1] ?? ported?.[2] ?? last.replace(/^\[(.*)\]$/, "$1");
  const address = IPV4_MAPPED.exec(bare)?.[1] ?? bare;
  return isIP(address) === 0 || address.includes("%") ? UNKNOWN_ADDRESS : address;
}

/**
 * Whose budget the request's write spends what it adds to a clip from; null on a host that
 * reads no address, which keeps no budget.
 */
export function budgetOf(deps: ServerDeps, req: Request): AddressBudget {
  const budgets = deps.addressBudgets?.() ?? null;
  if (!budgets) return null;
  return { address: clientAddress(req, budgets.header), dailyBytes: budgets.dailyClipBytes };
}

/** Whose budgets a save of a clip's whole text spends from; null as `budgetOf`. */
export function wholeSaveBudgetOf(deps: ServerDeps, req: Request): WholeSaveBudget {
  const budgets = deps.addressBudgets?.() ?? null;
  if (!budgets) return null;
  return {
    address: clientAddress(req, budgets.header),
    dailyBytes: budgets.dailyClipBytes,
    dailyRewriteBytes: budgets.dailyRewriteBytes,
  };
}

/** Whose budgets an upload's registration spends its size and its rows from; null as `budgetOf`. */
export function uploadBudgetOf(deps: ServerDeps, req: Request): UploadBudget {
  const budgets = deps.addressBudgets?.() ?? null;
  if (!budgets) return null;
  return {
    address: clientAddress(req, budgets.header),
    dailyFileBytes: budgets.dailyFileBytes,
    dailyClipBytes: budgets.dailyClipBytes,
  };
}

/** Whose day of reads a response's clip text spends from, and the site's; null as `budgetOf`. */
export function readBudgetOf(deps: ServerDeps, req: Request): ReadBudget {
  const budgets = deps.addressBudgets?.() ?? null;
  if (!budgets) return null;
  return {
    address: clientAddress(req, budgets.header),
    dailyBytes: budgets.dailyReadBytes,
    siteDailyBytes: budgets.siteDailyReadBytes,
  };
}

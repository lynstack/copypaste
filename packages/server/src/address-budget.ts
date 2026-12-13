import type {
  AddressBudget,
  ReadBudget,
  UploadBudget,
  WholeSaveBudget,
} from "@copypaste/db/queries";
import { clientAddress, UNKNOWN_ADDRESS } from "@copypaste/protocol/client-address";
import { logUnknownAddress } from "./limit-log.ts";
import type { ServerDeps } from "./server-deps.ts";

/** The client address in `req`'s `header` (`clientAddress`); logs a request that holds none. */
function addressOf(deps: ServerDeps, req: Request, header: string): string {
  const address = clientAddress(req.headers.get(header));
  if (address === UNKNOWN_ADDRESS) logUnknownAddress(deps, header);
  return address;
}

/** Whether any of `amounts` holds an address to something: null holds it to nothing. */
const holdsAny = (...amounts: (number | null)[]) => amounts.some((amount) => amount !== null);

/**
 * Whose budget the request's write spends what it adds to a clip from; null on a host that holds
 * no address to it, which reads no address and keeps no budget.
 */
export function budgetOf(deps: ServerDeps, req: Request): AddressBudget {
  const budgets = deps.addressBudgets?.() ?? null;
  if (!budgets || !holdsAny(budgets.dailyClipBytes)) return null;
  return {
    address: addressOf(deps, req, budgets.header),
    dailyBytes: budgets.dailyClipBytes,
  };
}

/** Whose budgets a save of a clip's whole text spends from; null as `budgetOf`. */
export function wholeSaveBudgetOf(deps: ServerDeps, req: Request): WholeSaveBudget {
  const budgets = deps.addressBudgets?.() ?? null;
  if (!budgets || !holdsAny(budgets.dailyClipBytes, budgets.dailyRewriteBytes)) return null;
  return {
    address: addressOf(deps, req, budgets.header),
    dailyBytes: budgets.dailyClipBytes,
    dailyRewriteBytes: budgets.dailyRewriteBytes,
  };
}

/** Whose budgets an upload's registration spends its size and its rows from; null as `budgetOf`. */
export function uploadBudgetOf(deps: ServerDeps, req: Request): UploadBudget {
  const budgets = deps.addressBudgets?.() ?? null;
  if (!budgets || !holdsAny(budgets.dailyFileBytes, budgets.dailyClipBytes)) return null;
  return {
    address: addressOf(deps, req, budgets.header),
    dailyFileBytes: budgets.dailyFileBytes,
    dailyClipBytes: budgets.dailyClipBytes,
  };
}

/**
 * Whose day of reads what a read sends spends from (`spend_read_budget`): a clip with its text, a
 * row without it (held to four times the day), a catch-up, an append's missed updates, entries,
 * a reveal, a write's record replayed; and the site's day, for text alone. Null as `budgetOf`. An
 * address is held to a day of reads whenever the site is (`readAddressBudgets`).
 */
export function readBudgetOf(deps: ServerDeps, req: Request): ReadBudget {
  const budgets = deps.addressBudgets?.() ?? null;
  if (!budgets || budgets.dailyReadBytes === null) return null;
  return {
    address: addressOf(deps, req, budgets.header),
    dailyBytes: budgets.dailyReadBytes,
    siteDailyBytes: budgets.siteDailyReadBytes,
  };
}

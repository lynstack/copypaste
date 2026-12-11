import type {
  AddressBudget,
  ReadBudget,
  UploadBudget,
  WholeSaveBudget,
} from "@copypaste/db/queries";
import { clientAddress } from "@copypaste/protocol/client-address";
import type { ServerDeps } from "./server-deps.ts";

/**
 * Whose budget the request's write spends what it adds to a clip from; null on a host that
 * reads no address, which keeps no budget.
 */
export function budgetOf(deps: ServerDeps, req: Request): AddressBudget {
  const budgets = deps.addressBudgets?.() ?? null;
  if (!budgets) return null;
  return {
    address: clientAddress(req.headers.get(budgets.header)),
    dailyBytes: budgets.dailyClipBytes,
  };
}

/** Whose budgets a save of a clip's whole text spends from; null as `budgetOf`. */
export function wholeSaveBudgetOf(deps: ServerDeps, req: Request): WholeSaveBudget {
  const budgets = deps.addressBudgets?.() ?? null;
  if (!budgets) return null;
  return {
    address: clientAddress(req.headers.get(budgets.header)),
    dailyBytes: budgets.dailyClipBytes,
    dailyRewriteBytes: budgets.dailyRewriteBytes,
  };
}

/** Whose budgets an upload's registration spends its size and its rows from; null as `budgetOf`. */
export function uploadBudgetOf(deps: ServerDeps, req: Request): UploadBudget {
  const budgets = deps.addressBudgets?.() ?? null;
  if (!budgets) return null;
  return {
    address: clientAddress(req.headers.get(budgets.header)),
    dailyFileBytes: budgets.dailyFileBytes,
    dailyClipBytes: budgets.dailyClipBytes,
  };
}

/** Whose day of reads a response's clip text spends from, and the site's; null as `budgetOf`. */
export function readBudgetOf(deps: ServerDeps, req: Request): ReadBudget {
  const budgets = deps.addressBudgets?.() ?? null;
  if (!budgets) return null;
  return {
    address: clientAddress(req.headers.get(budgets.header)),
    dailyBytes: budgets.dailyReadBytes,
    siteDailyBytes: budgets.siteDailyReadBytes,
  };
}

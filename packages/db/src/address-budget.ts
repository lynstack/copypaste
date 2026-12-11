/**
 * Whose day's budget a write spends what it adds to a clip from (`spend_address_budget`, its
 * 'clips' kind): the client address the host read the request from, and the bytes that address's
 * writes may add to what clips store in a day. Null: the host reads no address, and no budget is
 * kept.
 */
export type AddressBudget = { address: string; dailyBytes: number } | null;

/**
 * The budgets a save of a clip's whole text spends from: what it adds to the clip, as
 * `AddressBudget`, and all it writes, whatever it replaces, from the address's day of rewrites
 * (`dailyRewriteBytes`, the 'rewrites' kind). Null as `AddressBudget`'s.
 */
export type WholeSaveBudget = {
  address: string;
  dailyBytes: number;
  dailyRewriteBytes: number;
} | null;

/** `budget` as the arguments every function that spends from one takes; none for null. */
export const budgetArgs = (budget: AddressBudget) =>
  budget ? { p_address: budget.address, p_address_bytes: budget.dailyBytes } : {};

/** `budget` as the arguments a function that writes a clip's whole text takes; none for null. */
export const wholeSaveBudgetArgs = (budget: WholeSaveBudget) =>
  budget ? { ...budgetArgs(budget), p_address_rewrite_bytes: budget.dailyRewriteBytes } : {};

/**
 * The budgets an upload's registration spends from: its size from the address's day of uploads
 * (`dailyFileBytes`), and its rows from its day of what clips store in the database
 * (`dailyClipBytes`, an `AddressBudget`'s `dailyBytes`). Null as `AddressBudget`'s.
 */
export type UploadBudget = {
  address: string;
  dailyFileBytes: number;
  dailyClipBytes: number;
} | null;

/**
 * Whose day of reads a clip's text sent in a response spends from (`spend_read_budget`), before it
 * is sent: the client address's (`dailyBytes`), and every address's together, each counted up to
 * its own day (`siteDailyBytes`; null: no cap). Null as `AddressBudget`'s.
 */
export type ReadBudget = {
  address: string;
  dailyBytes: number;
  siteDailyBytes: number | null;
} | null;

/** `budget` as the argument every function that sends a clip's text takes; none for null. */
export const readBudgetArgs = (budget: ReadBudget) =>
  budget
    ? {
        p_reads: {
          address: budget.address,
          address_bytes: budget.dailyBytes,
          site_bytes: budget.siteDailyBytes,
        },
      }
    : {};

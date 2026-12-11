/**
 * Whose day's budget a write spends what it adds to a clip from (`spend_address_budget`, its
 * 'clips' kind): the client address the host read the request from, and the bytes that address's
 * writes may add to what clips store in a day (null: no limit, and nothing is spent of it). Null:
 * the site sets none of the amounts the write is counted against, so no address is read and no
 * budget is kept.
 */
export type AddressBudget = { address: string; dailyBytes: number | null } | null;

/**
 * The budgets a save of a clip's whole text spends from: what it adds to the clip, as
 * `AddressBudget`, and all it writes, whatever it replaces, from the address's day of rewrites
 * (`dailyRewriteBytes`, the 'rewrites' kind). Each amount, and the whole, null as
 * `AddressBudget`'s.
 */
export type WholeSaveBudget = {
  address: string;
  dailyBytes: number | null;
  dailyRewriteBytes: number | null;
} | null;

/**
 * `amounts` without those that are null, which a SQL function's argument left out takes for no
 * limit.
 */
const setAmounts = <K extends string>(
  amounts: Record<K, number | null>,
): Partial<Record<K, number>> =>
  Object.fromEntries(
    Object.entries<number | null>(amounts).filter(([, amount]) => amount !== null),
  ) as Partial<Record<K, number>>;

/** `budget` as the arguments every function that spends from one takes; none for null. */
export const budgetArgs = (budget: AddressBudget) =>
  budget
    ? { p_address: budget.address, ...setAmounts({ p_address_bytes: budget.dailyBytes }) }
    : {};

/** `budget` as the arguments a function that writes a clip's whole text takes; none for null. */
export const wholeSaveBudgetArgs = (budget: WholeSaveBudget) =>
  budget
    ? {
        ...budgetArgs(budget),
        ...setAmounts({ p_address_rewrite_bytes: budget.dailyRewriteBytes }),
      }
    : {};

/**
 * The budgets an upload's registration spends from: its size from the address's day of uploads
 * (`dailyFileBytes`), and its rows from its day of what clips store in the database
 * (`dailyClipBytes`, an `AddressBudget`'s `dailyBytes`). Each amount, and the whole, null as
 * `AddressBudget`'s.
 */
export type UploadBudget = {
  address: string;
  dailyFileBytes: number | null;
  dailyClipBytes: number | null;
} | null;

/** `budget` as the arguments of the function that registers an upload; none for null. */
export const uploadBudgetArgs = (budget: UploadBudget) =>
  budget
    ? {
        p_address: budget.address,
        ...setAmounts({
          p_address_bytes: budget.dailyFileBytes,
          p_address_row_bytes: budget.dailyClipBytes,
        }),
      }
    : {};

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

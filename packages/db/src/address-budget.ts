/**
 * Whose day's budget a write spends what it adds to a clip from (`spend_address_budget`, its
 * 'clips' kind): the client address the host read the request from, and the bytes that address's
 * writes may add to what clips store in a day. Null: the host reads no address, and no budget is
 * kept.
 */
export type AddressBudget = { address: string; dailyBytes: number } | null;

/** `budget` as the arguments every function that spends from one takes; none for null. */
export const budgetArgs = (budget: AddressBudget) =>
  budget ? { p_address: budget.address, p_address_bytes: budget.dailyBytes } : {};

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

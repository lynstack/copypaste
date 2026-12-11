import { DbError } from "./db-driver.ts";

/** The SQLSTATE the database raises a refusal with, its code in the hint. */
const REFUSED_CODE = "PT409";

/** A write the database refused (`REFUSED_CODE`): why, and the refusal's code from the hint. */
export type Refused = { status: "refused"; reason: string; code: string | null };

/** `call`'s result, or the refusal it was raised with; any other error is thrown. */
export async function refusable<T>(
  call: Promise<T>,
): Promise<{ status: "answered"; data: T } | Refused> {
  return call.then(
    (data) => ({ status: "answered" as const, data }),
    (error: unknown) => {
      if (!(error instanceof DbError && error.code === REFUSED_CODE)) throw error;
      return { status: "refused" as const, reason: error.message, code: error.hint };
    },
  );
}

/**
 * Thrown by a read the database refused ("addressReadsSpent", "siteReadsSpent"), which has no
 * result to name a refusal by, as a write has: the API answers it as the refusal it names.
 */
export class ReadRefused extends Error {
  override name = "ReadRefused";
  readonly refusal: Refused;
  constructor(refusal: Refused) {
    super(refusal.reason);
    this.refusal = refusal;
  }
}

/** `call`'s result; a refusal it was raised with thrown as `ReadRefused`. */
export async function readOrRefused<T>(call: Promise<T>): Promise<T> {
  const answer = await refusable(call);
  if (answer.status === "refused") throw new ReadRefused(answer);
  return answer.data;
}

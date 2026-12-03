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

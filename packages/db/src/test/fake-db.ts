import { DbError, type DbDriver } from "../db-driver.ts";

/** What the fake driver records, and what its next call returns: `data`, or `error` raised. */
export const fake = {
  answer: { data: null, error: null } as {
    data: unknown;
    error: { code: string; message: string; hint?: string } | null;
  },
  rpcCalls: [] as [string, unknown][],
};

export function resetFake() {
  fake.rpcCalls.length = 0;
  fake.answer = { data: null, error: null };
}

/** A driver that records each call and returns `fake.answer`'s data, or raises its error. */
export const fakeDb: DbDriver = {
  async call(fn, args) {
    fake.rpcCalls.push([fn, args]);
    if (fake.answer.error) throw new DbError(fake.answer.error);
    return fake.answer.data as never;
  },
};

/** A database error with `code`, as every driver raises it. */
export const conflict = (code: string, message = "refused", hint = "") => ({
  data: null,
  error: { code, message, hint },
});

/** `value`, failing the test with `what` when it is missing (e.g. an index past the end). */
export function defined<T>(value: T | undefined, what = "a value"): T {
  if (value === undefined) throw new Error(`Expected ${what}, got undefined`);
  return value;
}

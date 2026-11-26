/**
 * The one change that turns `before` into `after`, keeping their common start and end, so a
 * selection mapped through it stays on the text around the change.
 */
export function changeBetween(
  before: string,
  after: string,
): { from: number; to: number; insert: string } {
  const max = Math.min(before.length, after.length);
  let prefix = 0;
  while (prefix < max && before[prefix] === after[prefix]) prefix++;

  let suffix = 0;
  while (
    suffix < max - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix++;
  }

  return {
    from: prefix,
    to: before.length - suffix,
    insert: after.slice(prefix, after.length - suffix),
  };
}

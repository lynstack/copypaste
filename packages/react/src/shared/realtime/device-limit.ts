/**
 * Whether this device comes after the first `max` on the channel, ordered by who joined first.
 * Every device sees the same payloads, so all agree on who is past the limit. Null until this
 * device's own presence is listed.
 */
export function isPastDeviceLimit(
  devices: { key: string; joinedAt: number }[],
  selfKey: string,
  max: number,
): boolean | null {
  if (!devices.some((d) => d.key === selfKey)) return null;
  const order = devices.toSorted((a, b) => a.joinedAt - b.joinedAt || a.key.localeCompare(b.key));
  return order.findIndex((d) => d.key === selfKey) >= max;
}

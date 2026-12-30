import { DEVICE_NAME_SEPARATOR } from "#/shared/lib";
import type { ChannelDevice } from "#/shared/realtime";
import { Avatar, AVATAR_COLORS, TypingMark, type AvatarIdentity } from "#/shared/ui";

/** The same color for a device on every screen that shows it. */
export function deviceColor(key: string): AvatarIdentity {
  let hash = 0;
  for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length] ?? 1;
}

/** "A" for "Chrome · Android": the system tells devices apart better than the browser. */
export function deviceInitial(name: string): string {
  const system = name.split(DEVICE_NAME_SEPARATOR).at(-1) ?? "";
  return system.charAt(0) || "?";
}

export function DeviceAvatar({
  device,
  size,
  className,
}: {
  device: Pick<ChannelDevice, "key" | "device" | "typing">;
  size?: "sm" | "md";
  className?: string;
}) {
  return (
    <Avatar
      initials={deviceInitial(device.device)}
      identity={deviceColor(device.key)}
      size={size}
      mark={device.typing ? <TypingMark /> : undefined}
      className={className}
    />
  );
}

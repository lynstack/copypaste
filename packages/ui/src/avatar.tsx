export { Avatar } from "@lynstack/gom-react/avatar";
export { AvatarGroup } from "@lynstack/gom-react/avatar-group";
export type { AvatarIdentity } from "@lynstack/gom-react/avatar";

/** The identity colors an avatar's ring takes. */
export const AVATAR_COLORS = [1, 2, 3, 4, 5] as const;

/** Three dots in a bubble, pulsing: someone is typing. */
export function TypingMark() {
  return (
    <span className="flex h-2.5 items-center gap-px rounded-full bg-primary px-0.5">
      {[0, 150, 300].map((delay) => (
        <span
          key={delay}
          className="size-1 animate-pulse rounded-full bg-primary-foreground"
          style={{ animationDelay: `${delay}ms` }}
        />
      ))}
    </span>
  );
}

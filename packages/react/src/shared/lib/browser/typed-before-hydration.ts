import { useEffectEvent, useLayoutEffect, type RefObject } from "react";

/**
 * Hands `take` what was typed in the controlled field `field` holds before the page's scripts ran,
 * if anything: React leaves it there as it hydrates, then erases it with its state's value on the
 * next render. `take` sets that state. The field takes `autoComplete="off"`, or this also hands
 * over what the browser restores on Back, without the choices that were made for it.
 */
export function useTypedBeforeHydration(
  field: RefObject<HTMLInputElement | HTMLTextAreaElement | null>,
  take: (typed: string) => void,
) {
  const takeTyped = useEffectEvent(take);
  // In the commit that hydrates the field, before any other render can erase it.
  useLayoutEffect(() => {
    const typed = field.current?.value;
    if (typed) takeTyped(typed);
  }, [field]);
}

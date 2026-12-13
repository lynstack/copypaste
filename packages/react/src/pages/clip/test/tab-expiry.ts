import { within, type BoundFunctions, type queries } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";

/**
 * A tab's helpers for the clip's expiry, which the header's expiry button opens from `lg`, the
 * width tests render at: `tab` the tab's queries, `user` its user.
 */
export function tabExpiry(tab: BoundFunctions<typeof queries>, user: UserEvent) {
  /** The header's expiry button, which opens the expiry's card. */
  const expiryChip = () => tab.getByRole("button", { name: /^Expiry/ });
  /** The expiry's card, opened under the header's expiry button unless it is open already. */
  const expiryCard = async () => {
    const chip = expiryChip();
    if (chip.getAttribute("aria-expanded") !== "true") await user.click(chip);
    return tab.findByRole("region", { name: "Expiry" });
  };
  /** Opens the lifetimes to pick in the expiry's card, unless they are open already. */
  const openLifetimes = async () => {
    const card = await expiryCard();
    const change = within(card).queryByRole("button", { name: "Change", expanded: false });
    if (change) await user.click(change);
  };
  return {
    /** Adds time from the expiry's card, e.g. `addTime("+1h")`. */
    addTime: async (label: string) => {
      const group = within(await expiryCard()).getByRole("group", { name: "Add time" });
      return user.click(within(group).getByRole("button", { name: label }));
    },
    /** Whether the expiry's card offers time to add. */
    offersTimeToAdd: async () =>
      within(await expiryCard()).queryByRole("group", { name: "Add time" }) !== null,
    /** Picks a lifetime from now in the expiry's card, e.g. `pickLifetime("2 hours")`. */
    pickLifetime: async (label: string) => {
      await openLifetimes();
      const group = tab.getByRole("group", { name: /^(Or delete after|Start over, from now)$/ });
      return user.click(within(group).getByRole("button", { name: label }));
    },
    /** Keeps the clip while in use from the expiry's card, offered while it expires. */
    keepWhileUsed: async () => {
      await openLifetimes();
      return user.click(tab.getByRole("button", { name: "Keep while in use" }));
    },
    /** Whether the header's expiry button says the clip is kept while in use. */
    showsKept: () => expiryChip().textContent.includes("Kept while in use"),
    /** The time the expiry's card says the clip is deleted at ("02:32 PM"). */
    expiryShown: async () => {
      const deletedAt = within(await expiryCard()).getByText(/deleted at /).textContent;
      return /deleted at (.+)$/.exec(deletedAt)?.[1] ?? null;
    },
  };
}

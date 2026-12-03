// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ChoiceCard } from "./choice-card.tsx";

describe("ChoiceCard", () => {
  it("is a button named by its title, described by its line, doing what it is given", async () => {
    const onClick = vi.fn();
    render(<ChoiceCard icon="I" title="Passphrase" description="Asks for it" onClick={onClick} />);
    const card = screen.getByRole("button", { name: "Passphrase", description: "Asks for it" });
    await userEvent.setup().click(card);
    expect(onClick).toHaveBeenCalledOnce();
  });
});

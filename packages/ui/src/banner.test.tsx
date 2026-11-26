// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Banner } from "./banner.tsx";

describe("Banner", () => {
  it.each([
    ["a neutral banner", {}, null],
    ["a danger banner", { tone: "danger" as const }, "alert"],
    ["a danger banner a live region announces", { tone: "danger" as const, announced: true }, null],
    ["a banner naming its region", { tone: "danger" as const, labelledBy: "t" }, "region"],
  ])("gives %s the role %j", (_case, props, role) => {
    render(
      <>
        <span id="t">Title</span>
        <Banner {...props}>Message</Banner>
      </>,
    );
    const banner = screen.getByText("Message");
    expect(banner.getAttribute("role")).toBe(role);
  });

  it("is named by the text it is labelled by", () => {
    render(
      <>
        <span id="t">Unlock</span>
        <Banner labelledBy="t">Form</Banner>
      </>,
    );
    screen.getByRole("region", { name: "Unlock" });
  });
});

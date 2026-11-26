// @vitest-environment jsdom
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { expect, it } from "vitest";
import { useSiteLimits } from "./use-site-limits";

function MaxFiles() {
  const limits = useSiteLimits();
  return <p>{limits ? limits.maxFiles : "unknown"}</p>;
}

it("renders no limit on the server", () => {
  expect(renderToString(<MaxFiles />)).toBe("<p>unknown</p>");
});

it("asks the limits while rendered, and renders them once told", async () => {
  render(<MaxFiles />);
  screen.getByText("unknown");
  await screen.findByText(String(TEST_SITE_LIMITS.maxFiles));
});

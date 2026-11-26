// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { ErrorBoundary } from "./error-boundary.tsx";

let fails = true;
function Flaky() {
  if (fails) throw new Error("render failed");
  return <p>rendered</p>;
}

it("shows the fallback for children that fail, and renders them again on retry", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const user = userEvent.setup();
  render(
    <ErrorBoundary fallback={(retry) => <button onClick={retry}>retry</button>}>
      <Flaky />
    </ErrorBoundary>,
  );
  expect(screen.queryByText("rendered")).toBeNull();
  fails = false;
  await user.click(screen.getByRole("button", { name: "retry" }));
  screen.getByText("rendered");
});

it("tells onError each error its children threw", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const onError = vi.fn();
  const error = new Error("render failed");
  function Failing(): never {
    throw error;
  }
  render(
    <ErrorBoundary fallback={() => <p>failed</p>} onError={onError}>
      <Failing />
    </ErrorBoundary>,
  );
  screen.getByText("failed");
  expect(onError).toHaveBeenCalledExactlyOnceWith(error);
});

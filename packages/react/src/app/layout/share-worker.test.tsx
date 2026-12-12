// @vitest-environment jsdom
import { render, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { setClientConfig } from "#/shared/config";
import { ShareWorker } from "./share-worker";

describe("ShareWorker", () => {
  it("registers the share worker below the base path, for the share folder alone, drawing nothing", async () => {
    const register = vi.fn(async () => ({ active: {} }));
    vi.stubGlobal("navigator", { serviceWorker: { register } });
    setClientConfig({ basePath: "/paste" });
    const { container } = render(<ShareWorker />);
    await waitFor(() =>
      expect(register).toHaveBeenCalledExactlyOnceWith("/paste/share-worker.js", {
        scope: "/paste/clip-share/",
      }),
    );
    expect(container.innerHTML).toBe("");
  });
});

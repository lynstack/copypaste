// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { it } from "vitest";
import { clientConfig } from "#/shared/config";
import { ClientConfigProvider } from "./client-config-provider";

function BasePath() {
  return <p>{clientConfig().basePath}</p>;
}

it("gives what renders below it the host's config, before it renders", () => {
  render(
    <ClientConfigProvider config={{ basePath: "/paste" }}>
      <BasePath />
    </ClientConfigProvider>,
  );
  screen.getByText("/paste");
});

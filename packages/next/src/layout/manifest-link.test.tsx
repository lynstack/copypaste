import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ManifestLink } from "./manifest-link";

describe("ManifestLink", () => {
  it.each([
    ["", "/manifest.webmanifest"],
    ["/paste", "/paste/manifest.webmanifest"],
  ])(
    "fetches the manifest of the app mounted under %j with the unlock cookie",
    (basePath, href) => {
      expect(renderToStaticMarkup(<ManifestLink basePath={basePath} />)).toBe(
        `<link rel="manifest" href="${href}" crossorigin="use-credentials"/>`,
      );
    },
  );
});

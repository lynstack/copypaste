import { MESSAGES } from "@copypaste/react/shared/i18n";
import { designTokens, themeTokens } from "@copypaste/ui/testing";
import { NAME_CASE } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import { lockPage, PASSWORD_FIELD } from "./lock-page";

describe("lock page", () => {
  it("asks for the password in the reader's language, posting back to the same address", () => {
    const html = lockPage("vi", false);
    expect(html).toContain('<html lang="vi">');
    expect(html).toContain(`<title>${MESSAGES.vi.siteLock.title}</title>`);
    expect(html).toContain('<form method="post">');
    expect(html).toContain('name="password" type="password"');
    expect(html).not.toContain('role="alert"');
  });

  it("says a wrong attempt was wrong, tied to the field", () => {
    const html = lockPage("en", true);
    expect(html).toMatch(
      new RegExp(
        `<p id="wrong" class="wrong" role="alert"><svg[^>]*aria-hidden="true">.*</svg><span>${MESSAGES.en.siteLock.wrong}</span></p>`,
      ),
    );
    expect(html).toContain('aria-invalid="true" aria-describedby="wrong"');
  });

  it("loads nothing and names nothing of the app", () => {
    const html = lockPage("en", false);
    expect(html).not.toMatch(/<script|src=|_next|CopyPaste|clip/i);
  });

  it("uses the app's design tokens, as @copypaste/ui's styles.css defines them in each theme", () => {
    const app = designTokens();
    const page = themeTokens(lockPage("en", false));
    for (const theme of ["light", "dark"] as const) {
      expect(Object.keys(page[theme]).length).toBeGreaterThan(0);
      for (const [name, value] of Object.entries(page[theme])) {
        expect([theme, name, value]).toEqual([theme, name, app[theme][name]]);
      }
    }
  });
});

it("spells the password form field in snake_case", () => {
  expect(PASSWORD_FIELD).toMatch(NAME_CASE.snake);
});

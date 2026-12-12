import { SHARE_FOLDER } from "@copypaste/core/paths";
import { editor } from "@copypaste/e2e/clip-page";
import { sitePath } from "@copypaste/e2e/servers";
import { expect, test } from "@copypaste/e2e/test";
import type { Page } from "@playwright/test";

// What another app shares with the installed app, end to end: the manifest's share target posts
// to the share worker's folder, as the system does, and the home page's paste box takes it.

const SHARE_ACTION = sitePath(`/${SHARE_FOLDER}`);

/** Waits until this page's browser runs the share worker, which every page registers. */
async function shareWorkerActive(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(
        async (scope) => !!(await navigator.serviceWorker.getRegistration(scope))?.active,
        SHARE_ACTION,
      ),
    )
    .toBe(true);
}

/** Posts a share to the share target from the page, as a top-level navigation, as the OS does. */
async function postShare(page: Page, share: { title: string; text: string; file: string }) {
  await page.evaluate(
    ({ action, share }) => {
      const form = document.createElement("form");
      form.method = "post";
      form.enctype = "multipart/form-data";
      form.action = action;
      for (const name of ["title", "text"] as const) {
        const input = document.createElement("input");
        input.name = name;
        input.value = share[name];
        form.append(input);
      }
      const files = document.createElement("input");
      files.type = "file";
      files.name = "files";
      const picked = new DataTransfer();
      picked.items.add(new File([`contents of ${share.file}`], share.file));
      files.files = picked.files;
      form.append(files);
      document.body.append(form);
      form.submit();
    },
    { action: SHARE_ACTION, share },
  );
}

test("fills the home page's paste box with what another app shared, which a new clip then holds", async ({
  page,
}) => {
  await page.goto(sitePath("/"));
  await shareWorkerActive(page);
  const posted = page.waitForResponse((r) => r.url().endsWith(SHARE_ACTION));
  await postShare(page, { title: "A page", text: "shared words", file: "shared.txt" });
  expect((await posted).fromServiceWorker()).toBe(true);

  await expect(page.getByLabel("Text to share")).toHaveValue("A page\nshared words");
  await expect(page.getByText("Nothing is sent until you create the clip")).toBeVisible();
  await expect(page.getByRole("list", { name: "Attached files" })).toContainText("shared.txt");
  await page.getByRole("button", { name: "Create clip" }).click();

  // The editor draws each line as an element of its own, which its text runs together.
  await expect(editor(page)).toHaveText("A pageshared words");
  await expect(page.getByText("shared.txt").first()).toBeVisible();
  await page.goto(sitePath("/"));
  await expect(page.getByLabel("Text to share")).toBeVisible();
  await expect(page.getByText("Shared from another app")).toHaveCount(0);
});

test.describe("without the share worker", () => {
  test.use({ serviceWorkers: "block" });

  test("sends the browser home saying the share didn't arrive", async ({ page }) => {
    await page.goto(sitePath("/"));
    await postShare(page, { title: "", text: "lost", file: "lost.txt" });
    // In the page, not the live region that reads it out.
    const said = page.getByRole("main").getByText("What you shared didn't arrive.");
    await expect(said).toHaveText("What you shared didn't arrive. Share it again.");
    expect(new URL(page.url()).search).toBe("");
  });
});

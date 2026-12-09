import { attach, clipLink, clipName, editor, saved, typeInEditor } from "@copypaste/e2e/clip-page";
import { expect, test } from "@copypaste/e2e/test";
import { COLLECTOR_PORT, TRACED_PORT, TRACED_SERVICE } from "./traced-site";

// The same build as the other tests, sending its spans to the stand-in collector.
const TRACED = `http://localhost:${TRACED_PORT}`;
// The batch processor's delay, five seconds, and the time an export takes.
const EXPORTED_WITHIN_MS = 15_000;

/** Every OTLP export the collector has received: the path it went to, its body's bytes. */
async function received(): Promise<{ path: string; body: Buffer }[]> {
  const res = await fetch(`http://localhost:${COLLECTOR_PORT}/received`);
  return ((await res.json()) as { path: string; body: string }[]).map(({ path, body }) => ({
    path,
    body: Buffer.from(body, "base64"),
  }));
}

/** The spans whose names `traced` asks after, in the order asked, each whether any export holds. */
const SPANS = [
  "PUT /api/clip",
  "GET /api/clip",
  "POST /api/clip/files/[fileId]",
  "find_and_renew_clip",
];

const holds = (exports: { body: Buffer }[], text: string) =>
  exports.some(({ body }) => body.includes(text));

test("sends spans of a clip's requests, none naming the clip or a signed link", async ({
  page,
}) => {
  const name = clipName();
  await page.goto(`${TRACED}${clipLink(name)}`);
  await typeInEditor(page, "traced words");
  await expect(saved(page)).toBeVisible();
  // Confirming an upload, the server asks the file store through signed links (`fetch` spans).
  await attach(page, "traced.txt", "traced file");
  await page.reload();
  await expect(editor(page)).toHaveText("traced words");

  // Protobuf writes each string as its UTF-8 bytes, so a name in any span would show in a body.
  await expect
    .poll(
      async () => {
        const exports = await received();
        return SPANS.map((span) => holds(exports, span));
      },
      { timeout: EXPORTED_WITHIN_MS },
    )
    .toEqual(SPANS.map(() => true));
  const exports = await received();
  expect(new Set(exports.map(({ path }) => path))).toEqual(new Set(["/v1/traces"]));
  expect(holds(exports, TRACED_SERVICE)).toBe(true);
  for (const secret of [
    name,
    "traced words",
    "traced file",
    "X-Amz-Signature",
    "X-Amz-Credential",
  ]) {
    expect(holds(exports, secret), secret).toBe(false);
  }
});

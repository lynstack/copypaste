import { defined } from "@copypaste/vitest-config";
import { recordSpans } from "@copypaste/vitest-config/tracing";
import { describe, expect, it, vi } from "vitest";
import { DbError } from "./db-driver.ts";
import { postgrestDb } from "./postgrest-driver.ts";

const SUPABASE = {
  url: "https://example.supabase.co/rest/v1",
  token: null,
  apiKey: "sb_secret_key",
};

/** Responds to every request with `response`, recording each; the real postgrest-js sends them. */
function answer(response: () => Response | Promise<Response>) {
  const sent = vi.fn<typeof fetch>(async () => response());
  vi.stubGlobal("fetch", sent);
  return sent;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** The request postgrest-js made: its URL, method, headers and body. */
function requestOf(sent: ReturnType<typeof answer>) {
  const [input, init] = defined(sent.mock.calls[0]);
  return {
    url: String(input),
    method: init?.method,
    headers: new Headers(init?.headers),
    body: init?.body,
  };
}

describe("postgrestDb", () => {
  it("makes each call a span (tracedDriver)", async () => {
    answer(() => json({ ok: true }));
    const { spans } = await recordSpans(() =>
      postgrestDb(SUPABASE).call("find_and_renew_clip", { p_slug: "s", p_write_proof_hashes: [] }),
    );
    expect(spans.map((span) => span.name)).toEqual(["find_and_renew_clip"]);
  });

  it("posts the call to the function's REST path, on the app's schema, giving its data", async () => {
    const sent = answer(() => json({ id: "c1" }));
    await expect(
      postgrestDb(SUPABASE).call("find_and_renew_clip", { p_slug: "a", p_write_proof_hashes: [] }),
    ).resolves.toEqual({
      id: "c1",
    });
    const request = requestOf(sent);
    expect(request.url).toBe("https://example.supabase.co/rest/v1/rpc/find_and_renew_clip");
    expect(request.method).toBe("POST");
    expect(request.headers.get("content-profile")).toBe("copypaste");
    expect(request.body).toBe(JSON.stringify({ p_slug: "a", p_write_proof_hashes: [] }));
  });

  it.each([
    ["a Supabase project's, behind its gateway", SUPABASE, null, "sb_secret_key"],
    [
      "a plain PostgREST",
      { url: "https://api.example.com", token: "jwt", apiKey: null },
      "Bearer jwt",
      null,
    ],
    [
      "a PostgREST behind a gateway of its own",
      { url: "https://api.example.com", token: "jwt", apiKey: "gateway-key" },
      "Bearer jwt",
      "gateway-key",
    ],
  ] as const)(
    "sends the token and API key its settings give, and nothing else, to %s",
    async (_, settings, authorization, apiKey) => {
      const sent = answer(() => json(null));
      await postgrestDb(settings).call("find_and_renew_clip", {
        p_slug: "a",
        p_write_proof_hashes: [],
      });
      const { headers } = requestOf(sent);
      expect(headers.get("authorization")).toBe(authorization);
      expect(headers.get("apikey")).toBe(apiKey);
    },
  );

  it.each([
    ["with its hint", "filesBlockEncryption", "filesBlockEncryption"],
    ["without one", null, null],
  ])("raises the database's error as a DbError, %s", async (_case, hint, expected) => {
    answer(() => json({ code: "PT409", message: "refused", details: null, hint }, 409));
    const error = await postgrestDb(SUPABASE)
      .call("find_and_renew_clip", { p_slug: "a", p_write_proof_hashes: [] })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DbError);
    expect(error).toMatchObject({ code: "PT409", message: "refused", hint: expected });
  });

  it("keeps the message of a request that got no answer, which postgrest-js gives a code", async () => {
    answer(() => Promise.reject(new TypeError("fetch failed")));
    const error = await postgrestDb(SUPABASE)
      .call("find_and_renew_clip", { p_slug: "a", p_write_proof_hashes: [] })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DbError);
    expect(error).toMatchObject({ code: "", hint: null });
    expect((error as Error).message).toContain("fetch failed");
  });

  it.each([
    ["an empty body", ""],
    ["a null body", "null"],
  ])(
    "raises a failure answered with %s as a DbError, though the body names no error",
    async (_, body) => {
      answer(
        () => new Response(body, { status: 503, headers: { "content-type": "application/json" } }),
      );
      const error = await postgrestDb(SUPABASE)
        .call("find_and_renew_clip", { p_slug: "a", p_write_proof_hashes: [] })
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(DbError);
      expect(error).toMatchObject({ code: "", hint: null });
    },
  );

  it("never keeps as its message the page of a gateway, an error with no code", async () => {
    const page = "<html>502: POST /rest/v1/rpc/find_and_renew_clip secret-name</html>";
    answer(() => new Response(page, { status: 502, headers: { "content-type": "text/html" } }));
    const error = await postgrestDb(SUPABASE)
      .call("find_and_renew_clip", { p_slug: "secret-name", p_write_proof_hashes: [] })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DbError);
    expect(error).toMatchObject({
      code: "",
      message: "The database answered with an error that names no code",
    });
    expect(JSON.stringify(error)).not.toContain("secret-name");
    expect(String((error as Error).stack)).not.toContain("secret-name");
  });
});

import { createPublicKey, randomBytes, verify, type webcrypto } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { newSecrets } from "./secrets.mts";

vi.mock("node:crypto", { spy: true });

type Jwk = webcrypto.JsonWebKey & { kid?: string };

/** The JWT's header and claims, and whether a key of `jwks` named by its `kid` signed it. */
function opened(jwt: string, jwks: Jwk[]) {
  const [header = "", claims = "", signature = ""] = jwt.split(".");
  const read = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString()) as unknown;
  const head = read(header) as { alg: string; kid: string };
  const jwk = jwks.find((key) => key.kid === head.kid);
  const signedBy =
    jwk !== undefined &&
    verify(
      "sha256",
      Buffer.from(`${header}.${claims}`),
      { key: createPublicKey({ key: jwk, format: "jwk" }), dsaEncoding: "ieee-p1363" },
      Buffer.from(signature, "base64url"),
    );
  return { alg: head.alg, claims: read(claims), signedBy };
}

describe("newSecrets for the supabase stack", () => {
  const secrets = newSecrets("supabase");
  const jwks = (JSON.parse(secrets.JWT_JWKS ?? "") as { keys: Jwk[] }).keys;

  it.each([
    ["ANON_JWT", "anon"],
    ["SERVICE_ROLE_JWT", "service_role"],
  ])("signs the gateway's %s with the project's ES256 key, which JWT_JWKS holds", (name, role) => {
    const jwt = opened(secrets[name] ?? "", jwks);
    expect(jwt.alg).toBe("ES256");
    expect(jwt.signedBy).toBe(true);
    expect(jwt.claims).toMatchObject({ role });
  });

  it("publishes public keys alone: no shared secret verifies a token", () => {
    expect(jwks.map((key) => key.kty)).toEqual(["EC", "EC"]);
    expect(jwks.every((key) => key.d === undefined)).toBe(true);
  });

  it("gives opaque publishable and secret keys, as a project's", () => {
    expect(secrets.SUPABASE_PUBLISHABLE_KEY).toMatch(/^sb_publishable_[\w-]{32}$/);
    expect(secrets.SUPABASE_SECRET_KEY).toMatch(/^sb_secret_[\w-]{32}$/);
  });

  it("gives Realtime a cookie Erlang can't read as a flag, whatever bytes are drawn", () => {
    // Base64url writes 0xfb first as `-`.
    vi.mocked(randomBytes).mockImplementation((size: number) => Buffer.alloc(size, 0xfb));
    expect(newSecrets("supabase").REALTIME_RELEASE_COOKIE).toBe("fb".repeat(28));
  });
});

// The secrets a deployment of the app needs, made once and kept in a file of its own: by
// `pnpm stack:up` for a local stack (stack.mts) and by `pnpm selfhost:init` (selfhost.mts).
import {
  generateKeyPairSync,
  randomBytes,
  randomUUID,
  sign,
  type KeyObject,
  type webcrypto,
} from "node:crypto";
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";

/** A JWK named by its `kid`, as JWKS and JWT headers name a key. */
type JsonWebKey = webcrypto.JsonWebKey & { kid: string };

/** What the secrets are for: a stack on Supabase's own services, or on plain Postgres. */
export type SecretsSetup = "supabase" | "standalone";

const random = (bytes: number) => randomBytes(bytes).toString("base64url");
const base64url = (value: string | Buffer) => Buffer.from(value).toString("base64url");

/** A new ES256 key pair, named by a new `kid`: its private and public JWKs, and the key. */
function es256Key(): { privateJwk: JsonWebKey; publicJwk: JsonWebKey; key: KeyObject } {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const kid = randomUUID();
  return {
    privateJwk: { ...privateKey.export({ format: "jwk" }), kid, alg: "ES256" },
    publicJwk: { ...publicKey.export({ format: "jwk" }), kid, alg: "ES256", use: "sig" },
    key: privateKey,
  };
}

/**
 * An ES256 JWT of `role`, signed with `signer`'s key: what the stack's gateway hands its services
 * for a request that names its publishable (`anon`) or secret (`service_role`) key, as a
 * project's gateway mints one.
 */
function roleJwt(role: "anon" | "service_role", signer: ReturnType<typeof es256Key>): string {
  const header = { alg: "ES256", typ: "JWT", kid: signer.privateJwk.kid };
  const now = Math.floor(Date.now() / 1000);
  const claims = { role, iss: "supabase", iat: now, exp: now + 10 * 365 * 24 * 3600 };
  const body = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claims))}`;
  const signature = sign("sha256", Buffer.from(body), {
    key: signer.key,
    dsaEncoding: "ieee-p1363",
  });
  return `${body}.${signature.toString("base64url")}`;
}

/** New secrets for `setup`: those both setups need, and its own. */
export function newSecrets(setup: SecretsSetup): Record<string, string> {
  const app = es256Key();
  const common = {
    POSTGRES_PASSWORD: random(24),
    S3_ACCESS_KEY_ID: random(12),
    S3_SECRET_ACCESS_KEY: random(30),
    REALTIME_SIGNING_KEY: JSON.stringify(app.privateJwk),
    REALTIME_TOPIC_SECRET: random(32),
    REALTIME_SERVER_SECRET: random(32),
    CRON_SECRET: random(32),
  };
  if (setup === "standalone") return { ...common, APP_DB_PASSWORD: random(24) };
  // The project's own signing key, as Supabase Auth's: it signs the gateway's JWTs.
  const project = es256Key();
  return {
    ...common,
    // What Auth signs with, and what every service verifies a JWT by: the app's key's public
    // half too, so its live-sync tokens open private channels. No shared secret signs anything.
    JWT_KEYS: JSON.stringify([{ ...project.privateJwk, key_ops: ["sign", "verify"] }]),
    // Auth, Realtime and Storage refuse to start without a shared secret; nothing here signs
    // with it, so no token made with it exists.
    JWT_SECRET: random(40),
    JWT_JWKS: JSON.stringify({ keys: [app.publicJwk, project.publicJwk] }),
    ANON_JWT: roleJwt("anon", project),
    SERVICE_ROLE_JWT: roleJwt("service_role", project),
    // Opaque, as a Supabase project's: the gateway alone knows the role each stands for.
    SUPABASE_PUBLISHABLE_KEY: `sb_publishable_${random(24)}`,
    SUPABASE_SECRET_KEY: `sb_secret_${random(24)}`,
    SECRET_KEY_BASE: random(64),
    // Realtime encrypts its tenants' settings with exactly 16 characters.
    REALTIME_DB_ENC_KEY: randomBytes(8).toString("hex"),
    // Hex: Erlang takes it as an argument, and one starting with base64url's `-` as a flag.
    REALTIME_RELEASE_COOKIE: randomBytes(28).toString("hex"),
  };
}

/**
 * Writes `lines` to `file`, readable by this user alone, in a folder only it may enter; refuses
 * to replace a file there already, which holds the secrets a deployment runs on.
 */
export function writeSecretsFile(file: URL, lines: Record<string, string>): void {
  mkdirSync(new URL(".", file), { recursive: true, mode: 0o700 });
  chmodSync(new URL(".", file), 0o700);
  if (existsSync(file)) throw new Error(`${file.pathname} exists already`);
  const text = Object.entries(lines).map(([name, value]) => `${name}=${value}`);
  // "wx" refuses a file made since the check, too.
  writeFileSync(file, `${text.join("\n")}\n`, { mode: 0o600, flag: "wx" });
}

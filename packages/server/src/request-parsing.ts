import { isValidSlug } from "@copypaste/core/slug";
import {
  AddClipLinkRequest,
  AddKeySlotRequest,
  CLIP_CREATED_AT_HEADER,
  CLIP_KEY_PROOF_HEADER,
  CLIP_NAME_HEADER,
  ChangeExpiryRequest,
  ClipCreatedAtHeader,
  type ClipRef,
  DROP_ENTRIES_PARAMS,
  isFileId,
  KeyProofHeader,
  NewFileRequest,
  RealtimeGrantRequest,
  RekeyClipRequest,
  refusalOfIssue,
  RevealClipRequest,
  SaveClipRequest,
  SendEntryRequest,
  TakenEntries,
  UUID_RE,
} from "@copypaste/protocol/api";
import * as v from "valibot";
import { hashSecret } from "./hashed-secret.ts";
import { HttpError, refused } from "./http.ts";

// Every part of a request a route reads (its path's params, headers and body) is parsed here,
// each problem gets a 400 naming it, or the refusal a person can meet (`refusalOfIssue`).

/**
 * Parses a request body with its schema from `@copypaste/protocol/api`, or throws HttpError
 * naming the first problem: the refusal a person can meet (`refusalOfIssue`), else a plain 400.
 */
function parseBody<S extends v.GenericSchema>(schema: S, body: unknown): v.InferOutput<S> {
  const result = v.safeParse(schema, body, { abortEarly: true });
  if (result.success) return result.output;
  const [issue] = result.issues;
  const code = refusalOfIssue(issue);
  throw code ? refused(code) : new HttpError(400, issue.message);
}

export const parseSaveBody = (body: unknown) => parseBody(SaveClipRequest, body);
export const parseExtendBody = (body: unknown) => parseBody(ChangeExpiryRequest, body);
export const parseNewFileBody = (body: unknown) => parseBody(NewFileRequest, body);
export const parseRealtimeBody = (body: unknown) => parseBody(RealtimeGrantRequest, body);
export const parseRevealBody = (body: unknown) => parseBody(RevealClipRequest, body);
export const parseAddKeySlotBody = (body: unknown) => parseBody(AddKeySlotRequest, body);
export const parseRekeyBody = (body: unknown) => parseBody(RekeyClipRequest, body);
export const parseAddLinkBody = (body: unknown) => parseBody(AddClipLinkRequest, body);
export const parseSendEntryBody = (body: unknown) => parseBody(SendEntryRequest, body);

/**
 * The entries `req` names in its query (`DROP_ENTRIES_PARAMS`), as `TakenEntries`; throws
 * HttpError(400) naming the first problem when either is missing or not a number of its kind.
 */
export function parseTakenEntries(req: Request): TakenEntries {
  const query = new URL(req.url).searchParams;
  const numberOf = (name: string) => {
    const raw = query.get(name);
    return raw === null || raw === "" ? undefined : Number(raw);
  };
  return parseBody(TakenEntries, {
    through: numberOf(DROP_ENTRIES_PARAMS.through),
    count: numberOf(DROP_ENTRIES_PARAMS.count),
  });
}

/** Normalizes a file id from the URL, or throws 400 if it isn't a UUID. */
export function parseFileId(raw: string): string {
  const id = raw.toLowerCase();
  if (!isFileId(id)) throw new HttpError(400, "Invalid file id");
  return id;
}

/** A link's id from a route's path, lower-cased; throws HttpError(400) unless it is a UUID. */
export function parseLinkId(raw: string): string {
  const id = raw.toLowerCase();
  if (!UUID_RE.test(id)) throw new HttpError(400, "Invalid link id");
  return id;
}

/**
 * The name of the clip `req` is about, from its `CLIP_NAME_HEADER`, decoded and lower-cased;
 * throws HttpError(400) when the header is missing, malformed or not a valid clip name.
 */
export function parseSlug(req: Request): string {
  const raw = req.headers.get(CLIP_NAME_HEADER);
  if (raw === null) throw new HttpError(400, `${CLIP_NAME_HEADER} is required`);
  let slug: string;
  try {
    slug = decodeURIComponent(raw).toLowerCase();
  } catch {
    throw new HttpError(400, "Invalid clip name");
  }
  if (!isValidSlug(slug)) throw new HttpError(400, "Invalid clip name");
  return slug;
}

/**
 * The request's JSON body: invalid JSON throws HttpError(400), and valid JSON that isn't an
 * object reads as `{}`. Validate the fields after.
 */
export async function readJson(req: Request): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new HttpError(400, "Invalid JSON body");
  }
  return body && typeof body === "object" && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {};
}

/**
 * The header `name` of `req`, parsed with `schema`; null when the request sends none. Throws
 * HttpError(400) naming the first problem when it is malformed.
 */
export function parseHeader<S extends v.GenericSchema<string, unknown>>(
  req: Request,
  name: string,
  schema: S,
): v.InferOutput<S> | null {
  const value = req.headers.get(name);
  if (value === null) return null;
  const parsed = v.safeParse(schema, value);
  if (!parsed.success) throw new HttpError(400, parsed.issues[0].message);
  return parsed.output;
}

/**
 * The keys' write proofs `req` carries (`CLIP_KEY_PROOF_HEADER`), up to `MAX_KEY_PROOFS`; none
 * when the header is absent. Throws HttpError(400) for a header not of that form.
 */
export const parseKeyProofs = (req: Request): readonly string[] =>
  parseHeader(req, CLIP_KEY_PROOF_HEADER, KeyProofHeader) ?? [];

/**
 * The hashes of the keys' write proofs `req` carries, as an encrypted clip stores its own
 * (`hashSecret`): what loading the clip renews it for (`find_and_renew_clip`). None when it sends
 * none, or a header not of their form, which proves no key: `requesterOf` refuses that one once
 * the clip it is about is known.
 */
export function sentKeyProofHashes(req: Request): string[] {
  const parsed = v.safeParse(KeyProofHeader, req.headers.get(CLIP_KEY_PROOF_HEADER));
  return parsed.success ? parsed.output.map(hashSecret) : [];
}

/**
 * The clip a change is asked for on: its name (`parseSlug`), and the clip it held when shown, by
 * the `createdAt` the request names (`CLIP_CREATED_AT_HEADER`), which it must.
 */
export function parseClipRef(req: Request): ClipRef {
  const slug = parseSlug(req);
  const createdAt = parseHeader(req, CLIP_CREATED_AT_HEADER, ClipCreatedAtHeader);
  if (createdAt === null) throw new HttpError(400, `${CLIP_CREATED_AT_HEADER} is required`);
  return { slug, createdAt };
}

import { isValidSlug } from "@copypaste/core/slug";
import {
  CLIP_CREATED_AT_HEADER,
  CLIP_NAME_HEADER,
  ChangeExpiryRequest,
  ClipCreatedAtHeader,
  type ClipRef,
  isFileId,
  NewFileRequest,
  RealtimeGrantRequest,
  refusalOfIssue,
  RevealClipRequest,
  SaveClipRequest,
} from "@copypaste/protocol/api";
import * as v from "valibot";
import { HttpError, refused } from "./http.ts";

// Every part of a request a route reads (its path's params, headers and body) is parsed here,
// each problem answered as a 400 naming it, or as the refusal a person can meet.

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

/** Normalizes a file id from the URL, or throws 400 if it isn't a UUID. */
export function parseFileId(raw: string): string {
  const id = raw.toLowerCase();
  if (!isFileId(id)) throw new HttpError(400, "Invalid file id");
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
export function parseHeader<S extends v.GenericSchema<string>>(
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
 * The clip a change is asked for on: its name (`parseSlug`), and the clip it held when shown, by
 * the `createdAt` the request names (`CLIP_CREATED_AT_HEADER`), which it must.
 */
export function parseClipRef(req: Request): ClipRef {
  const slug = parseSlug(req);
  const createdAt = parseHeader(req, CLIP_CREATED_AT_HEADER, ClipCreatedAtHeader);
  if (createdAt === null) throw new HttpError(400, `${CLIP_CREATED_AT_HEADER} is required`);
  return { slug, createdAt };
}

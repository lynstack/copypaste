// The clip API's client, on the host's URL, owner tokens, key proofs and upload.
export { ApiError, type ApiFailure } from "./api-error.ts";
export { API_TIMEOUT_MS } from "./api-sender.ts";
export { createClipApi, type ClipApi, type HolderLink } from "./clip-api.ts";
export type { ClipApiDeps, KeyProofs, OwnerTokens } from "./clip-api.types.ts";
export type { SitePass } from "./site-pass.ts";
export { fetchUpload, type Upload } from "./upload.ts";

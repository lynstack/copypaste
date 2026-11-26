import { ClipRoute } from "./clip-route";

/**
 * One static page for every clip: it never reads `params`, so it is prerendered once and served
 * from the CDN. The client reads the clip name from the URL.
 */
export function ClipPage() {
  return <ClipRoute />;
}

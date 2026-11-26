// What the app decides before every request, for a framework's adapter to carry out: the
// request's ID, the site lock and the security headers.
export { requestCookie, setCookieHeader, type CookieToSet } from "./cookies";
export { PASSWORD_FIELD } from "./lock-page";
export { decideProxy, type ProxyDecision } from "./proxy-decision";
export { appSecurityHeaders, exactOrigin, LOCKED_HEADERS } from "./security-headers";
export { pathOwner, type PathOwner, UNLOCKED_ENDPOINTS } from "./app-paths";
export { issuePass, UNLOCK_COOKIE } from "./unlock-pass";

// Runs before every request, on the config the host gives: the request's ID, the site lock and
// the security headers (@copypaste/host), as Next.js runs a proxy.
export { createProxy, type ProxyOptions } from "./proxy";

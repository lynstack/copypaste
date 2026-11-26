// What a host's tests check its routes and files with: where the locale rewrites send a request,
// the size of an icon, and the browser bar's color in each theme.
export { serve, type RewrittenRequest } from "./serve";
export { pngSize } from "@copypaste/host/testing";
export { THEME_COLORS } from "@copypaste/react/app/theme";

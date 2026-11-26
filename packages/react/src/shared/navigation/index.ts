// How the page moves between its paths: the host's router and link, the browser's by default.
export {
  Link,
  NavigationProvider,
  useRouter,
  type LinkProps,
  type Navigation,
  type Router,
} from "./navigation";
// The page's location, moved within the page and watched by what it shows.
export { pushLocation, replaceLocation, subscribeToLocation } from "./location";

// Serves the production build as the Docker image does: the standalone server, given the static
// files `next build` leaves outside it, on PORT (default 27100, as `pnpm dev` and the image).
import { cpSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { hostPath } from "../project-root.ts";

process.env.PORT ||= "27100";
// The server binds to HOSTNAME, which some shells and containers set to the machine's name.
process.env.HOSTNAME = "0.0.0.0";

const host = path.join(import.meta.dirname, "..");
// Traced from the project's root, the server sits at this host's path inside the output.
const standalone = path.join(host, ".next/standalone", hostPath);
cpSync(path.join(host, ".next/static"), path.join(standalone, ".next/static"), { recursive: true });
await import(pathToFileURL(path.join(standalone, "server.js")).href);

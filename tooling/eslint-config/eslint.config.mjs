import { defineConfig } from "eslint/config";
import { plugins, rules } from "./index.mjs";

export default defineConfig([...plugins, ...rules({ rootDir: import.meta.dirname })]);

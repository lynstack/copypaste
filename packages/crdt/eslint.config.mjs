import { plugins, rules } from "@copypaste/eslint-config";
import { defineConfig } from "eslint/config";

export default defineConfig([...plugins, ...rules({ rootDir: import.meta.dirname })]);

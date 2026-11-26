/** The repository's Prettier `printWidth`, which generated JSON keeps within. */
const PRINT_WIDTH = 100;

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

const isPrimitive = (value: Json) => value === null || typeof value !== "object";

/**
 * `value` printed at `indent`, after `lead` characters on its first line and before `trail` on
 * its last: an array of primitives on one line when it fits, every object one entry per line.
 */
function printed(value: Json, indent: string, lead: number, trail: number): string {
  if (isPrimitive(value)) return JSON.stringify(value);
  const inner = `${indent}  `;
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    // Prettier fits those on lines by rules of their own, which no generated file needs.
    if (value.some(Array.isArray)) throw new Error("jsonFile prints no arrays of arrays");
    if (value.every(isPrimitive)) {
      const oneLine = `[${value.map((item) => JSON.stringify(item)).join(", ")}]`;
      if (lead + oneLine.length + trail <= PRINT_WIDTH) return oneLine;
    }
    const items = value.map(
      (item, at) => `${inner}${printed(item, inner, inner.length, at < value.length - 1 ? 1 : 0)}`,
    );
    return `[\n${items.join(",\n")}\n${indent}]`;
  }
  const entries = Object.entries(value);
  if (entries.length === 0) return "{}";
  const lines = entries.map(([key, item], at) => {
    const head = `${inner}${JSON.stringify(key)}: `;
    return `${head}${printed(item, inner, head.length, at < entries.length - 1 ? 1 : 0)}`;
  });
  return `{\n${lines.join(",\n")}\n${indent}}`;
}

/**
 * A JSON file's text as Prettier writes it (json-file.test.ts checks): arrays of primitives on
 * one line where they fit, objects expanded, and a final newline. Throws on an array of arrays.
 */
export function jsonFile(value: unknown): string {
  // Through JSON first, so what is printed is what JSON holds (no undefined, no functions).
  return `${printed(JSON.parse(JSON.stringify(value)) as Json, "", 0, 0)}\n`;
}

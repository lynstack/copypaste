import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { compile } from "tailwindcss";

/** This library's folder, where its stylesheet is. */
const UI = path.join(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);

/** Tailwind compiled with this library's stylesheet, so its tokens resolve as they do in a page. */
const compiler = compile(readFileSync(path.join(UI, "styles.css"), "utf8"), {
  base: UI,
  loadStylesheet: async (id, base) => {
    const file =
      id === "tailwindcss"
        ? require.resolve("tailwindcss/index.css")
        : id.startsWith(".")
          ? path.resolve(base, id)
          : createRequire(path.join(base, "_.js")).resolve(id);
    return { path: file, base: path.dirname(file), content: readFileSync(file, "utf8") };
  },
});

const SIDES = ["top", "right", "bottom", "left"];
const CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"];
const sides = (prefix: string, suffix = "", which = SIDES) =>
  which.map((side) => `${prefix}-${side}${suffix}`);

/** Shorthands Tailwind writes, as the longhands they set (left to right). */
const LONGHANDS: Record<string, string[]> = {
  padding: sides("padding"),
  "padding-inline": sides("padding", "", ["left", "right"]),
  "padding-block": sides("padding", "", ["top", "bottom"]),
  margin: sides("margin"),
  "margin-inline": sides("margin", "", ["left", "right"]),
  "margin-block": sides("margin", "", ["top", "bottom"]),
  inset: SIDES,
  "inset-inline": ["left", "right"],
  "inset-block": ["top", "bottom"],
  "border-width": sides("border", "-width"),
  "border-style": sides("border", "-style"),
  "border-color": sides("border", "-color"),
  "border-radius": CORNERS.map((corner) => `border-${corner}-radius`),
};

/** The variant prefix of a class (`sm:hover` of `sm:hover:bg-accent`), outside brackets. */
function condition(className: string): string {
  let depth = 0;
  let last = -1;
  [...className].forEach((char, i) => {
    if (char === "[") depth++;
    else if (char === "]") depth--;
    else if (char === ":" && depth === 0) last = i;
  });
  return last < 0 ? "" : className.slice(0, last);
}

const escapeClass = (className: string) => className.replace(/[^\w-]/g, (char) => `\\${char}`);

/** The CSS properties a class sets, as longhands, from Tailwind's output for it. */
function propertiesOf(css: string, className: string): string[] {
  const selector = `.${escapeClass(className)}`;
  const found = new Set<string>();
  let at = css.indexOf(selector);
  while (at >= 0) {
    const next = css.charAt(at + selector.length);
    if (!/[\w\\-]/.test(next)) {
      let depth = 0;
      let i = css.indexOf("{", at);
      const start = i;
      do {
        if (css[i] === "{") depth++;
        else if (css[i] === "}") depth--;
        i++;
      } while (depth > 0 && i < css.length);
      for (const [, name = ""] of css.slice(start, i).matchAll(/^\s*([a-z-]+)\s*:/gm)) {
        for (const longhand of LONGHANDS[name] ?? [name]) found.add(longhand);
      }
    }
    at = css.indexOf(selector, at + 1);
  }
  return [...found];
}

/** Every selection a recipe can make: each option of each variant, crossed. */
function selections(options: Record<string, readonly string[]>): Record<string, string>[] {
  return Object.entries(options).reduce<Record<string, string>[]>(
    (all, [variant, values]) => all.flatMap((sel) => values.map((v) => ({ ...sel, [variant]: v }))),
    [{}],
  );
}

/** A `cva` or `sva` recipe, whatever its variants: it is called here with every selection. */
type ClassRecipe = ((props: never) => unknown) & { readonly variantOptions: object };

/**
 * Each pair of classes that a recipe applies together and that set one CSS property under one
 * condition, for any selection: the stylesheet's order, not the recipe, would pick the winner.
 * Classes Tailwind doesn't know are reported too, but `group`, which sets nothing itself.
 */
export async function recipeConflicts(recipe: ClassRecipe): Promise<string[]> {
  const { build } = await compiler;
  const found = new Set<string>();
  const options = recipe.variantOptions as Record<string, readonly string[]>;
  for (const selection of selections(options)) {
    const result: unknown = Reflect.apply(recipe, undefined, [selection]);
    const elements = (typeof result === "string" ? { element: result } : result) as Record<
      string,
      string
    >;
    for (const [element, classes] of Object.entries(elements)) {
      const list = classes.split(/\s+/).filter(Boolean);
      const css = build(list);
      const setters = new Map<string, string>();
      for (const className of list) {
        const properties = propertiesOf(css, className);
        if (properties.length === 0 && className !== "group")
          found.add(`unknown class ${className}`);
        for (const property of properties) {
          const key = `${condition(className)}|${property}`;
          const other = setters.get(key);
          if (other && other !== className) {
            found.add(`${element}: ${other} and ${className} both set ${key}`);
          }
          setters.set(key, className);
        }
      }
    }
  }
  return [...found];
}

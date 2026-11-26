// Rules for React code: every word a person sees comes from the caller (an app's catalogs, or a
// library's props), and, for a package Next.js's config doesn't lint, React's own plugins.
import jsxA11y from "eslint-plugin-jsx-a11y";
import react from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";

/** Attributes a person sees or a screen reader says, which jsx-no-literals leaves alone. */
const SHOWN_ATTRIBUTES =
  "/^(alt|aria-description|aria-label|aria-placeholder|aria-roledescription|aria-valuetext|label|placeholder|title)$/";
/** A child's words picked by a condition or built in a template, which jsx-no-literals misses. */
const CHILD_EXPRESSION =
  ":matches(JSXElement, JSXFragment) > JSXExpressionContainer > :matches(ConditionalExpression, LogicalExpression, TemplateLiteral)";

/** The words jsx-no-literals misses, for `no-restricted-syntax`: `message` says where they go. */
export const shownWords = (message) =>
  [
    `JSXAttribute[name.name=${SHOWN_ATTRIBUTES}] Literal[value=/[a-zA-Z]/]`,
    `JSXAttribute[name.name=${SHOWN_ATTRIBUTES}] TemplateElement[value.raw=/[a-zA-Z]/]`,
    `${CHILD_EXPRESSION} > Literal[value=/[a-zA-Z]/]`,
    `${CHILD_EXPRESSION} > TemplateElement[value.raw=/[a-zA-Z]/]`,
  ].map((selector) => ({ selector, message }));

/**
 * No words written into JSX, nor into an attribute a person sees or hears: `message` says where
 * they come from instead. Needs the `react` plugin registered (`reactPlugins`, or Next.js's).
 */
export function words(message) {
  return [
    {
      files: ["**/*.tsx"],
      ignores: ["**/*.test.tsx"],
      rules: {
        "react/jsx-no-literals": [
          "error",
          { noStrings: true, ignoreProps: true, allowedStrings: ["#", "·", ":"] },
        ],
        "no-restricted-syntax": ["error", ...shownWords(message)],
      },
    },
  ];
}

/** React's, its hooks' and jsx-a11y's recommended rules, for a package Next.js doesn't lint. */
export const reactPlugins = [
  {
    files: ["**/*.tsx"],
    plugins: { react, "react-hooks": reactHooks, "jsx-a11y": jsxA11y },
    settings: { react: { version: "detect" } },
    rules: {
      ...react.configs.flat.recommended.rules,
      ...react.configs.flat["jsx-runtime"].rules,
      ...reactHooks.configs.recommended.rules,
      ...jsxA11y.flatConfigs.recommended.rules,
      // TypeScript checks props; Next.js's config turns this off too.
      "react/prop-types": "off",
    },
  },
];

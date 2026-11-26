import { Fragment, type ReactNode } from "react";

/**
 * Words with elements inside, for catalog entries like "Anyone who tries {name} can read it":
 * each `{part}` becomes the element given for it, wherever a language puts it.
 */
export function richText(template: string, parts: Record<string, ReactNode>): ReactNode {
  return template.split(/(\{\w+\})/).map((piece, i) => {
    const name = /^\{(\w+)\}$/.exec(piece)?.[1];
    return <Fragment key={i}>{name !== undefined && name in parts ? parts[name] : piece}</Fragment>;
  });
}

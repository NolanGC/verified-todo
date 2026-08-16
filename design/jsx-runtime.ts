// Automatic-runtime entry point. The repo tsconfig sets `"jsx": "react-jsx"`,
// so spec frames select this module with `@jsxImportSource ..` rather than a
// `@jsx` factory pragma (which react-jsx ignores).
import { Fragment, h, type Child, type Element } from "./html";

const toChildren = (children: unknown): Child[] => {
  if (children === undefined) return [];
  return Array.isArray(children) ? (children as Child[]) : [children as Child];
};

export const jsx = (tag: string, props: Record<string, unknown>): Element => {
  const { children, ...rest } = props ?? {};
  return h(tag, rest, ...toChildren(children));
};

export const jsxs = jsx;
export const jsxDEV = jsx;

export { Fragment };

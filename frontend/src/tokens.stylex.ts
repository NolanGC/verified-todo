import * as stylex from "@stylexjs/stylex";

// Must stay in a `*.stylex.ts` file with named exports; StyleX errors otherwise.
// `defineVars` becomes CSS custom properties (themeable via `createTheme`);
// `defineConsts` is inlined at build time. Values are Tailwind v4's scales.

export const colors = stylex.defineVars({
  page: "oklch(0.145 0 0)", // neutral-950
  surface: "oklch(0.205 0 0)", // neutral-900
  surfaceHover: "oklch(0.269 0 0)", // neutral-800
  control: "oklch(0.269 0 0)", // neutral-800
  controlHover: "oklch(0.371 0 0)", // neutral-700
  divider: "oklch(0.205 0 0)", // neutral-900
  border: "oklch(0.269 0 0)", // neutral-800
  borderControl: "oklch(0.371 0 0)", // neutral-700
  borderFocus: "oklch(0.708 0 0)", // neutral-400
  accent: "oklch(0.708 0 0)", // neutral-400
  text: "oklch(0.97 0 0)", // neutral-100
  textHover: "oklch(0.922 0 0)", // neutral-200
  textControl: "oklch(0.87 0 0)", // neutral-300
  textMuted: "oklch(0.708 0 0)", // neutral-400
  textFaint: "oklch(0.556 0 0)", // neutral-500
  textDanger: "oklch(0.704 0.191 22.216)", // red-400
});

export const space = stylex.defineConsts({
  xxs: "0.25rem",
  xs: "0.375rem",
  sm: "0.5rem",
  md: "0.75rem",
  lg: "1rem",
  xl: "1.5rem",
  xxl: "2rem",
  xxxl: "2.5rem",
  huge: "6rem",
});

export const fontSize = stylex.defineConsts({
  sm: "0.875rem",
  base: "1rem",
  xl2: "1.5rem",
  xl3: "1.875rem",
});

export const lineHeight = stylex.defineConsts({
  sm: "1.25rem",
  base: "1.5rem",
  xl2: "2rem",
  xl3: "2.25rem",
});

export const fontWeight = stylex.defineConsts({
  medium: "500",
  bold: "700",
});

export const layout = stylex.defineConsts({
  narrow: "24rem",
  prose: "36rem",
  wide: "64rem",
});

// Used as a computed key: `{ default: space.md, [breakpoints.sm]: space.lg }`.
export const breakpoints = stylex.defineConsts({
  sm: "@media (min-width: 40rem)",
});

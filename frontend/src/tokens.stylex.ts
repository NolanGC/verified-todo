import * as stylex from "@stylexjs/stylex";

// Must stay in a `*.stylex.ts` file with named exports; StyleX errors otherwise.
// `defineVars` becomes CSS custom properties (themeable via `createTheme`);
// `defineConsts` is inlined at build time. Values are Tailwind v4's scales.

// Values are the Paper design tokens (the external spec), not invented here.
// Keep the semantic slot names 1:1 with design/tokens.css where they overlap.
export const colors = stylex.defineVars({
  page: "#12100E",
  surface: "#1B1815",
  surfaceHover: "#241F1B",
  control: "#1B1815", // alias of surface
  controlHover: "#241F1B", // alias of surface-hover
  divider: "#221E1A",
  border: "#2C2622",
  borderControl: "#3A322C",
  borderFocus: "#E9A23B", // accent
  accent: "#E9A23B",
  text: "#F4EDE3",
  textHover: "#F4EDE3", // alias of text
  textControl: "#A2968A", // alias of text-muted
  textMuted: "#A2968A",
  textFaint: "#857A6F",
  textDanger: "#C4614A",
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
  xs: "0.75rem", // 12px
  sm: "0.875rem", // 14px
  base: "1rem", // 16px
  lg: "1.125rem",
  xl2: "1.5rem",
  xl3: "1.875rem",
  xl4: "2.5rem", // 40px
});

export const lineHeight = stylex.defineConsts({
  sm: "1.25rem", // 20px
  base: "1.5rem", // 24px
  xl2: "2rem",
  xl3: "2.25rem",
  xl4: "2.75rem", // 44px
});

export const fontWeight = stylex.defineConsts({
  medium: "500",
  semibold: "600",
  bold: "700",
});

export const letterSpacing = stylex.defineConsts({
  tight: "-0.02em",
  normal: "0em",
  wide: "0.08em",
});

export const radius = stylex.defineConsts({
  sm: "6px",
  md: "10px",
  lg: "14px",
  full: "999px",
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

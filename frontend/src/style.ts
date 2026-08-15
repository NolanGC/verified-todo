import * as stylex from "@stylexjs/stylex";
import { html } from "foldkit/html";

import {
  colors,
  fontSize,
  fontWeight,
  lineHeight,
  space,
} from "./tokens.stylex";

// Spreads `stylex.props` output into a foldkit attribute list:
//   h.button([...sx(h, styles.button, isBusy && styles.busy)], ["Add"])
export const sx = <Msg>(
  h: ReturnType<typeof html<Msg>>,
  ...styles: ReadonlyArray<stylex.StyleXStyles>
) => {
  const { className, style } = stylex.props(...styles);

  return [
    ...(className === undefined ? [] : [h.Class(className)]),
    ...(style === undefined ? [] : [h.Style(style as Record<string, string>)]),
  ];
};

// Styles shared across pages.
export const shared = stylex.create({
  screen: {
    minHeight: "100vh",
    backgroundColor: colors.page,
    color: colors.text,
  },

  centered: {
    paddingInline: space.xl,
    paddingBlock: space.huge,
  },

  heading: {
    fontSize: fontSize.xl2,
    lineHeight: lineHeight.xl2,
    fontWeight: fontWeight.bold,
  },

  field: {
    width: "100%",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: {
      default: colors.borderControl,
      ":focus-visible": colors.borderFocus,
    },
    backgroundColor: colors.page,
    paddingInline: space.lg,
    paddingBlock: space.md,
    color: colors.text,
    outlineStyle: "none",
    boxShadow: {
      default: null,
      ":focus-visible": `0 0 0 1px ${colors.borderFocus}`,
    },
    opacity: { default: null, ":disabled": 0.5 },
    "::placeholder": { color: colors.textFaint },
  },

  button: {
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: colors.borderControl,
    backgroundColor: {
      default: colors.control,
      ":hover": colors.controlHover,
    },
    paddingInline: space.lg,
    paddingBlock: space.md,
    fontWeight: fontWeight.medium,
    color: colors.text,
    opacity: { default: null, ":disabled": 0.5 },
  },

  errorText: {
    fontSize: fontSize.sm,
    lineHeight: lineHeight.sm,
    color: colors.textDanger,
  },

  // Visually hidden, still announced by screen readers.
  srOnly: {
    position: "absolute",
    width: "1px",
    height: "1px",
    padding: 0,
    margin: "-1px",
    overflow: "hidden",
    clipPath: "inset(50%)",
    whiteSpace: "nowrap",
    borderWidth: 0,
  },
});

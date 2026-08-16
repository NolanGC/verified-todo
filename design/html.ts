// Serializes Paper's exported JSX into HTML.
//
// The JSX is parsed by Bun's own JSX parser (see the `@jsx h` pragma in
// design/spec/*.jsx), so this module never inspects the source text. Style
// objects arrive as real JS objects and attribute values as real strings,
// which removes every escaping and tag-boundary hazard that string-level
// conversion has.

export type Child = Element | string | number | null | undefined | false | Child[];

export interface Element {
  readonly tag: string;
  readonly props: Readonly<Record<string, unknown>>;
  readonly children: readonly Child[];
}

export const Fragment = "#fragment";

export const h = (
  tag: string,
  props: Record<string, unknown> | null,
  ...children: Child[]
): Element => ({ tag, props: props ?? {}, children });

// HTML void elements. SVG shape elements are NOT listed: emitting an explicit
// close tag (`<path></path>`) is valid in both HTML and XML parsing contexts,
// so we never rely on self-closing syntax being honoured.
const VOID = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input",
  "link", "meta", "param", "source", "track", "wbr",
]);

// SVG presentation attributes that JSX camelCases and that must be emitted
// kebab-cased. Anything not listed here is passed through verbatim, which
// preserves genuinely camelCase SVG attributes such as viewBox and refX.
const KEBAB_ATTRS = new Set([
  "strokeWidth", "strokeLinecap", "strokeLinejoin", "strokeDasharray",
  "strokeDashoffset", "strokeMiterlimit", "strokeOpacity", "fillOpacity",
  "fillRule", "clipRule", "clipPath", "stopColor", "stopOpacity",
  "floodColor", "floodOpacity", "dominantBaseline", "textAnchor",
  "alignmentBaseline", "baselineShift", "letterSpacing", "wordSpacing",
  "fontFamily", "fontSize", "fontWeight", "fontStyle", "markerStart",
  "markerMid", "markerEnd", "paintOrder", "pointerEvents", "shapeRendering",
  "vectorEffect", "colorInterpolationFilters", "transformOrigin",
]);

const ALIASES: Record<string, string> = { className: "class", htmlFor: "for" };

const kebab = (name: string): string =>
  name
    .replace(/^Moz/, "-moz-")
    .replace(/^Webkit/, "-webkit-")
    .replace(/^ms(?=[A-Z])/, "-ms-")
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase();

const escapeText = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const escapeAttr = (s: string): string =>
  escapeText(s).replace(/"/g, "&quot;");

// Unitless CSS properties keep bare numeric values; everything else in Paper's
// export already carries an explicit unit as a string.
const styleToCss = (style: Record<string, unknown>): string =>
  Object.entries(style)
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([prop, value]) => `${kebab(prop)}: ${String(value)}`)
    .join("; ");

const attrsToHtml = (props: Readonly<Record<string, unknown>>): string =>
  Object.entries(props)
    .filter(([name, value]) =>
      name !== "children" && value !== null && value !== undefined && value !== false,
    )
    .map(([name, value]) => {
      if (name === "style" && typeof value === "object") {
        const css = styleToCss(value as Record<string, unknown>);
        return css ? ` style="${escapeAttr(css)}"` : "";
      }
      const attr = ALIASES[name] ?? (KEBAB_ATTRS.has(name) ? kebab(name) : name);
      if (value === true) return ` ${attr}`;
      return ` ${attr}="${escapeAttr(String(value))}"`;
    })
    .join("");

export const renderToHtml = (node: Child): string => {
  if (node === null || node === undefined || node === false) return "";
  if (Array.isArray(node)) return node.map(renderToHtml).join("");
  if (typeof node === "string") return escapeText(node);
  if (typeof node === "number") return String(node);

  const inner = node.children.map(renderToHtml).join("");
  if (node.tag === Fragment) return inner;

  const open = `<${node.tag}${attrsToHtml(node.props)}>`;
  return VOID.has(node.tag) ? open : `${open}${inner}</${node.tag}>`;
};

/**
 * `get_jsx` omits the artboard's own dimensions, so the frame's viewport is
 * supplied by the caller from the manifest rather than inferred from markup.
 */
export const wrapDocument = (
  markup: string,
  tokensCss: string,
  width: number,
  height: number,
): string => `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
${fontFaceCss()}
${tokensCss}
      html, body { margin: 0; padding: 0; background: var(--color-page); }
      body > div { width: ${width}px; height: ${height}px; }
    </style>
  </head>
  <body>${markup}</body>
</html>
`;

// Both the spec render and the app render must load the SAME font files so
// glyph metrics are identical across the two documents.
export const fontFaceCss = (): string => {
  const fonts = new URL("./fonts/", import.meta.url).href;
  return (
    `@font-face{font-family:Inter;src:url(${fonts}Inter.ttf) format("truetype");font-weight:100 900;}` +
    `@font-face{font-family:"Instrument Serif";src:url(${fonts}InstrumentSerif-Regular.ttf) format("truetype");font-weight:400;}`
  );
};

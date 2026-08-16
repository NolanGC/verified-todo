// Wraps an OpenPencil-exported HTML fragment (design/spec/*.html, produced by
// `bun design/export.ts`) into a full document for screenshotting.

/**
 * OpenPencil's export doesn't carry the artboard's own dimensions, and
 * exporting a node returns its CHILDREN, not the node's own box — so the
 * frame's background and page padding aren't in the markup either. Both are
 * page-canvas chrome, not exportable content, so the caller supplies them
 * from VIEWPORTS and this fixed page-shell CSS (must match the app's own
 * page padding: `padding: 96px` in frontend/src/main.ts's todosView).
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
      *, *::before, *::after { box-sizing: border-box; }
      html, body { margin: 0; padding: 0; background: var(--color-page); }
      body {
        box-sizing: border-box;
        width: ${width}px;
        height: ${height}px;
        display: flex;
        flex-direction: column;
        align-items: center;
        padding: 96px;
        overflow: hidden;
        font-synthesis: none;
        -webkit-font-smoothing: antialiased;
        -moz-osx-font-smoothing: grayscale;
      }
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

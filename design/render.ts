// Renders a Paper spec frame to an HTML document.
//   bun design/render.ts 'todos_in_loaded_many@1440'
import { renderToHtml, wrapDocument, type Child } from "./html";

const DIR = new URL(".", import.meta.url).pathname;

// Viewport per frame. The frame key's @suffix is the source of truth; get_jsx
// does not carry the artboard's dimensions. Shared with compare.ts.
export const VIEWPORTS: Record<string, { width: number; height: number }> = {
  "todos_in_loaded_many@1440": { width: 1440, height: 900 },
};

if (import.meta.main) {
  const key = process.argv[2];
  if (!key) throw new Error("usage: bun design/render.ts <frame-key>");

  const viewport = VIEWPORTS[key];
  if (!viewport) throw new Error(`no viewport registered for frame ${key}`);

  const frame: Child = (await import(`${DIR}spec/${key}.jsx`)).default;
  const tokens = await Bun.file(`${DIR}tokens.css`).text();

  const html = wrapDocument(renderToHtml(frame), tokens, viewport.width, viewport.height);
  const out = `${DIR}out/spec/${key}.html`;
  await Bun.write(out, html);

  console.log(`${out} (${html.length} bytes)`);
}

// Renders an OpenPencil spec frame (an HTML fragment exported by
// `bun design/export.ts`) to a full HTML document.
//   bun design/render.ts 'todos_in_loaded_many@1440'
import { wrapDocument } from "./html";

const DIR = new URL(".", import.meta.url).pathname;

// Viewport per frame. The frame key's @suffix is the source of truth; the
// OpenPencil export doesn't carry the artboard's dimensions. Shared with
// compare.ts and export.ts.
export const VIEWPORTS: Record<string, { width: number; height: number }> = {
  "todos_in_loaded_many@1440": { width: 1440, height: 900 },
  "todos_in_loading@1440": { width: 1440, height: 900 },
  "todos_in_empty@1440": { width: 1440, height: 900 },
  "todos_in_failed@1440": { width: 1440, height: 900 },
};

if (import.meta.main) {
  const keys = process.argv.slice(2);
  if (!keys.length)
    throw new Error("usage: bun design/render.ts <frame-key> [frame-key...]");

  // Read once, not per key — every frame shares the same token sheet.
  const tokens = await Bun.file(`${DIR}tokens.css`).text();

  for (const key of keys) {
    const viewport = VIEWPORTS[key];
    if (!viewport) throw new Error(`no viewport registered for frame ${key}`);

    const fragment = await Bun.file(`${DIR}spec/${key}.html`).text();
    const html = wrapDocument(
      fragment,
      tokens,
      viewport.width,
      viewport.height,
    );
    const out = `${DIR}out/spec/${key}.html`;
    await Bun.write(out, html);

    console.log(`${out} (${html.length} bytes)`);
  }
}

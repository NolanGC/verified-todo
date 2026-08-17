// Renders the real app view for a fixture model to a standalone HTML document.
//   bun scripts/render-app.ts 'todos_in_loaded_many@1440'
//
// This calls `view(model)` directly and mounts the returned VNode tree into a
// DOM element with foldkit's own patcher — no runtime, no commands, no network.
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { mkdir, readdir } from "node:fs/promises";

import { fontFaceCss } from "../../design/html";

process.env.VITE_API_URL ??= "http://localhost:8788";
await import("./stylex-register");

// Accepts several keys so the caller pays this script's import cost — happy-dom,
// StyleX registration, the whole app module graph — once for a whole run rather
// than once per frame.
const keys = process.argv.slice(2);
if (!keys.length)
  throw new Error(
    "usage: bun scripts/render-app.ts <frame-key> [frame-key...]",
  );

// snabbdom (pulled in by foldkit's vdom) reads `window` at import time.
GlobalRegistrator.register({ url: "http://localhost/todos" });

const { FIXTURES } = await import("../src/design/fixtures");
const main = await import("../src/main");
const { patch } = await import("../node_modules/foldkit/dist/vdom.js");

const { Context, Effect } = await import("effect");
const { MountTracker } = await import("foldkit/mount");
const { __clearRuntime, __htmlBuilder, __setRuntime } =
  await import("../node_modules/foldkit/dist/html/index.js");
const { Dispatch } =
  await import("../node_modules/foldkit/dist/runtime/runtime.js");

// `view()` only ever runs inside a runtime-pushed frame (Runtime's render
// loop, or Scene's own renderView) — `h.submodel` (used by the virtualized
// todo list) reads that frame and throws without one. This script calls
// `view()` directly, so it pushes a minimal standalone frame itself. No
// real dispatch is needed: this is a one-shot snapshot render, nothing
// here fires an event.
const noOpDispatch = {
  dispatchAsync: () => Effect.void,
  dispatchSync: () => {},
};
const runtimeContext = Context.make(Dispatch, noOpDispatch).pipe(
  Context.add(MountTracker, { started: () => {}, ended: () => {} }),
);

const h = __htmlBuilder<typeof main.Message.Type>();

const assetsDir = new URL("../dist/assets/", import.meta.url).pathname;
const assets = await readdir(assetsDir);
const cssFile = assets.find((f) => f.endsWith(".css"));
if (!cssFile)
  throw new Error(
    "no built stylesheet found in ../dist/assets; run vite build first",
  );
const builtCss = await Bun.file(`${assetsDir}${cssFile}`).text();

const outDir = new URL("../../design/out/app/", import.meta.url);
await mkdir(outDir, { recursive: true });

for (const key of keys) {
  const makeModel = FIXTURES[key as keyof typeof FIXTURES] as
    | (() => object)
    | undefined;
  if (!makeModel) throw new Error(`no fixture for ${key}`);

  // Each frame patches into its own fresh container in an emptied document, so
  // one frame's markup can never leak into the next one's snapshot.
  document.body.innerHTML = "";
  const container = document.createElement("div");
  container.id = "root";
  document.body.appendChild(container);

  __setRuntime(noOpDispatch.dispatchSync, runtimeContext);
  let doc: ReturnType<typeof main.view>;
  try {
    doc = main.view(makeModel() as never, h);
  } finally {
    __clearRuntime();
  }
  // Our views always produce a body; `Document.body` is typed as `Html` (nullable).
  patch(container, doc.body as NonNullable<typeof doc.body>);

  const html = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
${fontFaceCss()}
${builtCss}
    </style>
  </head>
  <body>${document.body.innerHTML}</body>
</html>
`;

  const outPath = `${outDir.pathname}${key}.html`;
  await Bun.write(outPath, html);
  console.log(`${outPath} (${html.length} bytes)`);
}

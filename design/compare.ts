// Renders every fixture's Paper spec frame and the app's render of the same
// model in ONE Chromium, screenshots both, and fails unless the pixels match.
// Outputs (overwritten each run) go to design/out/px/.
//   bun design/compare.ts                    # all fixtures
//   bun design/compare.ts <key> [key...]     # specific frames
import { $ } from "bun";

const DIR = new URL(".", import.meta.url).pathname;
const FRONTEND = new URL("../frontend/", import.meta.url).pathname;
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const fileUrl = (p: string) => `file://${p}`;

const specDir = `${DIR}out/spec/`;
const appDir = `${DIR}out/app/`;
const pxDir = `${DIR}out/px/`;

const { VIEWPORTS } = await import("./render.ts");
const requested = process.argv.slice(2);
const targets = requested.length ? requested.filter((k) => k in VIEWPORTS) : Object.keys(VIEWPORTS);
if (!targets.length) throw new Error("no fixtures found (VIEWPORTS is empty)");

await $`rm -rf ${pxDir}`.quiet();
await $`mkdir -p ${pxDir}`;

let failed = 0;
for (const key of targets) {
  await $`bun ${DIR}render.ts ${key}`;
  await $`bun ${FRONTEND}scripts/render-app.ts ${key}`;

  const { width, height } = VIEWPORTS[key];
  const shot = (htmlPath: string, pngPath: string) =>
    $`${CHROME} --headless --disable-gpu --force-device-scale-factor=1 --hide-scrollbars --window-size=${width},${height} --screenshot=${pngPath} ${fileUrl(htmlPath)}`.quiet();
  await shot(`${specDir}${key}.html`, `${pxDir}spec-${key}.png`);
  await shot(`${appDir}${key}.html`, `${pxDir}app-${key}.png`);

  // -metric writes "SSE (count)" to stderr; the parenthesised count is AE.
  const { stderr } = await $`compare -metric AE ${pxDir}spec-${key}.png ${pxDir}app-${key}.png null:`.nothrow();
  const ae = Number(stderr.toString().trim().match(/\((\d+)\)/)?.[1] ?? 0);

  // Diff image: differing pixels highlighted, so you can see where they are.
  await $`compare ${pxDir}spec-${key}.png ${pxDir}app-${key}.png ${pxDir}diff-${key}.png`.quiet().nothrow();

  const pct = (100 * ae) / (width * height);
  console.log(`${key}: ${ae}px (${pct.toFixed(2)}%) ${ae === 0 ? "PASS" : "FAIL"}`);
  if (ae > 0) failed++;
}

console.log(`\nOutputs (overwritten each run): ${pxDir}`);
console.log(failed ? `${failed} frame(s) differ` : "all frames match their Paper specs");
process.exit(failed ? 1 : 0);

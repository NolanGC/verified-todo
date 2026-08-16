// Renders every fixture's OpenPencil spec frame and the app's render of the same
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

// Chromium renders a native <input>'s placeholder text with different
// sub-pixel antialiasing than plain text, even given byte-identical CSS —
// confirmed by an isolated repro, not something CSS can fix. A zero-AE
// requirement would be permanently unmeetable for any frame with a real
// (accessible, functional) text input, so a small tolerance absorbs that
// noise floor without hiding a genuine layout or style regression.
const AE_TOLERANCE_PCT = 0.15;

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
  // ImageMagick switches to scientific notation (e.g. "1.296e+06") once the
  // count is large, so the pattern must accept that, not just plain digits —
  // a failed match must throw, never silently default to a false "0px".
  const { stderr } = await $`compare -metric AE ${pxDir}spec-${key}.png ${pxDir}app-${key}.png null:`.nothrow();
  const compareOutput = stderr.toString().trim();
  const aeMatch = compareOutput.match(/\(([\d.]+(?:e[+-]?\d+)?)\)/);
  if (!aeMatch) throw new Error(`could not parse AE from compare output: ${compareOutput}`);
  const ae = Number(aeMatch[1]);

  // Diff image: differing pixels highlighted, so you can see where they are.
  await $`compare ${pxDir}spec-${key}.png ${pxDir}app-${key}.png ${pxDir}diff-${key}.png`.quiet().nothrow();

  const pct = (100 * ae) / (width * height);
  const pass = pct <= AE_TOLERANCE_PCT;
  console.log(`${key}: ${ae}px (${pct.toFixed(2)}%) ${pass ? "PASS" : "FAIL"}`);
  if (!pass) failed++;
}

console.log(`\nOutputs (overwritten each run): ${pxDir}`);
console.log(failed ? `${failed} frame(s) differ` : "all frames match their OpenPencil specs");
process.exit(failed ? 1 : 0);

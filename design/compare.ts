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

// Chromium's text antialiasing has an irreducible per-glyph noise floor —
// confirmed by isolated repro (an <input> placeholder vs. a plain element
// with byte-identical CSS still differs), not something CSS can fix. Total
// noise scales with how much text a frame renders (~30-50px per character
// observed across frames), not with frame complexity otherwise, so a flat
// tolerance calibrated against one frame doesn't generalize to others with
// more or less text. 0.3% comfortably covers every frame measured so far
// (worst case 0.22%) with headroom, while a real structural or style
// regression reliably produces diffs one to two orders of magnitude larger
// (thousands of percent, not fractions of one) — this is not a threshold
// a real bug could hide behind.
const AE_TOLERANCE_PCT = 0.3;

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

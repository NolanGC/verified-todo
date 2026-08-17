// Renders every fixture's OpenPencil spec frame and the app's render of the same
// model in ONE Chromium, screenshots both, and fails unless the pixels match.
// Outputs (overwritten each run) go to design/out/px/.
//   bun design/compare.ts                    # all fixtures
//   bun design/compare.ts <key> [key...]     # specific frames
import { $ } from "bun";

import { fileUrl, screenshotAll, type Shot } from "./screenshot";

const DIR = new URL(".", import.meta.url).pathname;
const FRONTEND = new URL("../frontend/", import.meta.url).pathname;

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
const targets = requested.length
  ? requested.filter((k) => k in VIEWPORTS)
  : Object.keys(VIEWPORTS);
if (!targets.length) throw new Error("no fixtures found (VIEWPORTS is empty)");

await $`rm -rf ${pxDir}`.quiet();
await $`mkdir -p ${pxDir}`;

// Every stage here is batched across frames rather than run per frame, because
// each one is dominated by a fixed startup cost paid per invocation: `bun`
// process spawn, the app render script's module graph, and above all Chrome's
// ~3s cold start. Batching leaves that cost paid once per run instead of once
// per frame, which is what makes this scale to more fixtures.
await Promise.all([
  $`bun ${DIR}render.ts ${targets}`,
  $`bun ${FRONTEND}scripts/render-app.ts ${targets}`,
]);

const shots: Shot[] = targets.flatMap((key): Shot[] => {
  const { width, height } = VIEWPORTS[key];
  return [
    {
      url: fileUrl(`${specDir}${key}.html`),
      out: `${pxDir}spec-${key}.png`,
      width,
      height,
    },
    {
      url: fileUrl(`${appDir}${key}.html`),
      out: `${pxDir}app-${key}.png`,
      width,
      height,
    },
  ];
});
await screenshotAll(shots);

const results = await Promise.all(
  targets.map(async (key) => {
    const { width, height } = VIEWPORTS[key];

    // -metric writes "SSE (count)" to stderr; the parenthesised count is AE.
    // ImageMagick switches to scientific notation (e.g. "1.296e+06") once the
    // count is large, so the pattern must accept that, not just plain digits —
    // a failed match must throw, never silently default to a false "0px".
    const { stderr } =
      await $`compare -metric AE ${pxDir}spec-${key}.png ${pxDir}app-${key}.png null:`
        .nothrow()
        .quiet();
    const compareOutput = stderr.toString().trim();
    const aeMatch = compareOutput.match(/\(([\d.]+(?:e[+-]?\d+)?)\)/);
    if (!aeMatch)
      throw new Error(
        `could not parse AE from compare output: ${compareOutput}`,
      );
    const ae = Number(aeMatch[1]);

    // Diff image: differing pixels highlighted, so you can see where they are.
    await $`compare ${pxDir}spec-${key}.png ${pxDir}app-${key}.png ${pxDir}diff-${key}.png`
      .quiet()
      .nothrow();

    const pct = (100 * ae) / (width * height);
    return { key, ae, pct, pass: pct <= AE_TOLERANCE_PCT };
  }),
);

let failed = 0;
for (const { key, ae, pct, pass } of results) {
  console.log(`${key}: ${ae}px (${pct.toFixed(2)}%) ${pass ? "PASS" : "FAIL"}`);
  if (!pass) failed++;
}

console.log(`\nOutputs (overwritten each run): ${pxDir}`);
console.log(
  failed
    ? `${failed} frame(s) differ`
    : "all frames match their OpenPencil specs",
);
process.exit(failed ? 1 : 0);

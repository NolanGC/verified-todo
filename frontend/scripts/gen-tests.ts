// Writes the generated story tests from the machine registry.
//   bun frontend/scripts/gen-tests.ts
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";

process.env.VITE_API_URL ??= "http://localhost:8788";
// StyleX must be compiled by the Bun loader, and foldkit's differ reads
// `window` at import time; both registrations must precede app imports.
await import("./stylex-register");
GlobalRegistrator.register();

const { generatedFiles } = await import("./gen-core");

const dir = new URL("../tests/generated/", import.meta.url).pathname;
await mkdir(dir, { recursive: true });

for (const file of await readdir(dir)) {
  if (file.endsWith(".gen.test.ts")) {
    await rm(`${dir}${file}`);
  }
}

for (const file of generatedFiles()) {
  await writeFile(file.path, file.text);
}

console.log(`gen: wrote ${generatedFiles().length} file(s) to frontend/tests/generated`);

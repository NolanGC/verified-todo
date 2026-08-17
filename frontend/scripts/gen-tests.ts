// Writes the generated story and perf tests from the machine registry.
//   bun frontend/scripts/gen-tests.ts
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";

process.env.VITE_API_URL ??= "http://localhost:8788";
// StyleX must be compiled by the Bun loader, and foldkit's differ reads
// `window` at import time; both registrations must precede app imports.
await import("./stylex-register");
GlobalRegistrator.register();

const { generatedFiles, generatedPerfFiles } = await import("./gen-core");

const clean = async (dirUrl: string): Promise<void> => {
  const dir = new URL(dirUrl, import.meta.url).pathname;
  await mkdir(dir, { recursive: true });
  for (const file of await readdir(dir)) {
    if (file.endsWith(".gen.test.ts")) {
      await rm(`${dir}${file}`);
    }
  }
};

await clean("../tests/generated/");
await clean("../tests/generated-perf/");

const files = [...generatedFiles(), ...(await generatedPerfFiles())];
for (const file of files) {
  await writeFile(file.path, file.text);
}

console.log(
  `gen: wrote ${files.length} file(s) to frontend/tests/generated{,-perf}`,
);

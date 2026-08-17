// Edge coverage report over the machine registry: which generated stubs have
// a filled story, which are still todo, plus structural gates (orphan fills,
// stale codegen).   bun frontend/scripts/coverage.ts
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { readFile } from "node:fs/promises";

process.env.VITE_API_URL ??= "http://localhost:8788";
await import("./stylex-register");
GlobalRegistrator.register();

const { MACHINES } = await import("../src/machine/registry");
const { stubKeysOf } = await import("../src/machine/adapter");
const { generatedFiles, generatedPerfFiles } = await import("./gen-core");

let filled = 0;
let total = 0;
let orphans = 0;

for (const entry of MACHINES) {
  const { fills } = await import(`../tests/fills/${entry.name}.fills`);
  const keys = stubKeysOf(entry);
  total += keys.length;
  const missing = keys.filter((key) => fills[key] === undefined);
  filled += keys.length - missing.length;
  const orphanKeys = Object.keys(fills).filter((key) => !keys.includes(key));
  orphans += orphanKeys.length;

  console.log(
    `\n${entry.title}: ${keys.length - missing.length}/${keys.length} filled`,
  );
  for (const key of missing) console.log(`  todo  ${key}`);
  for (const key of orphanKeys)
    console.log(`  ORPHAN FILL (no such edge): ${key}`);
}

let stale = 0;
for (const file of [...generatedFiles(), ...(await generatedPerfFiles())]) {
  const onDisk = await readFile(file.path, "utf8").catch(() => null);
  if (onDisk !== file.text) {
    stale += 1;
    console.log(`STALE: ${file.path} (run: bun run gen:tests)`);
  }
}

const pct = total === 0 ? 100 : Math.round((filled / total) * 100);
console.log(`\nEdge coverage: ${filled}/${total} (${pct}%)`);

if (orphans > 0 || stale > 0) {
  console.error("FAIL: structural problems above must be fixed.");
  process.exit(1);
}

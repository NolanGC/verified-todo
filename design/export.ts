// Exports each fixture's frame from design/source/design.fig as an HTML
// fragment via the vendored OpenPencil CLI. VIEWPORTS' keys ARE the frame
// names inside design.fig, so a fixture maps 1:1 to a named frame.
//   bun design/export.ts                  # all fixtures
//   bun design/export.ts <key> [key...]   # specific frames
import { $ } from "bun";

import { VIEWPORTS } from "./render";

const DIR = new URL(".", import.meta.url).pathname;
const SOURCE = `${DIR}source/design.fig`;
const CLI = `${DIR}../repos/open-pencil/packages/cli/dist/index.mjs`;

const requested = process.argv.slice(2);
const targets = requested.length
  ? requested.filter((k) => k in VIEWPORTS)
  : Object.keys(VIEWPORTS);
if (!targets.length) throw new Error("no fixtures found (VIEWPORTS is empty)");

for (const key of targets) {
  const found =
    await $`bun ${CLI} find ${SOURCE} --name ${key} --type FRAME --json`.text();
  const matches = JSON.parse(found) as Array<{ id: string; name: string }>;
  const match = matches.find((m) => m.name === key);
  if (!match) throw new Error(`no frame named "${key}" in ${SOURCE}`);

  const out = `${DIR}spec/${key}.html`;
  await $`bun ${CLI} export ${SOURCE} -f html --css inline --node ${match.id} -o ${out}`;
  console.log(`${key} <- frame ${match.id}`);
}

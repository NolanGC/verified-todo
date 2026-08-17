// Mutation testing over the pure app logic (src/main.ts update/view).
// Applies one mutation at a time, runs the generated story suite, records
// killed/survived. The killer suite is Tier 1 only: fast, no browser.
//   bun frontend/scripts/mutate.ts
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";

const SRC = new URL("../src/main.ts", import.meta.url).pathname;
const BAK = `${SRC}.bak`;
const FRONTEND = new URL("..", import.meta.url).pathname;

const MAX_MUTANTS = 40;

interface Rule {
  readonly name: string;
  readonly find: string;
  readonly replace: string;
}

const RULES: ReadonlyArray<Rule> = [
  { name: "=== -> !==", find: "===", replace: "!==" },
  { name: "!== -> ===", find: "!==", replace: "===" },
  { name: "drop .trim()", find: ".trim()", replace: "" },
  { name: "&& -> ||", find: "&&", replace: "||" },
  { name: "|| -> &&", find: "||", replace: "&&" },
];

interface Mutant {
  readonly rule: Rule;
  readonly index: number;
  readonly line: number;
}

const lineOf = (source: string, index: number): string => {
  const start = source.lastIndexOf("\n", index - 1) + 1;
  const end = source.indexOf("\n", index);
  return source.slice(start, end === -1 ? source.length : end);
};

const isCodeLine = (source: string, index: number): boolean => {
  const trimmed = lineOf(source, index).trimStart();
  return !trimmed.startsWith("//") && !trimmed.startsWith("*");
};

const runSuite = (): Promise<number> =>
  new Promise((resolve) => {
    const child = spawn("bun", ["run", "test:generated"], {
      cwd: FRONTEND,
      stdio: "ignore",
    });
    child.on("exit", (code) => resolve(code ?? 0));
  });

// Recover from a crashed previous run before touching anything.
if (existsSync(BAK)) {
  writeFileSync(SRC, readFileSync(BAK, "utf8"));
  unlinkSync(BAK);
  console.log("recovered src/main.ts from leftover backup");
}

const original = readFileSync(SRC, "utf8");

const mutants: Array<Mutant> = [];
for (const rule of RULES) {
  let index = original.indexOf(rule.find);
  while (index !== -1) {
    if (isCodeLine(original, index)) {
      mutants.push({
        rule,
        index,
        line: original.slice(0, index).split("\n").length,
      });
    }
    index = original.indexOf(rule.find, index + 1);
  }
}
const selected = mutants.slice(0, MAX_MUTANTS);
console.log(
  `mutation sites found: ${mutants.length}, running ${selected.length} (cap ${MAX_MUTANTS})`,
);

const baseline = await runSuite();
if (baseline !== 0) {
  console.error("killer suite must be green before mutating; aborting");
  process.exit(1);
}

let killed = 0;
const survivors: Array<Mutant> = [];

try {
  writeFileSync(BAK, original);
  for (const [i, mutant] of selected.entries()) {
    const mutated =
      original.slice(0, mutant.index) +
      mutant.rule.replace +
      original.slice(mutant.index + mutant.rule.find.length);
    writeFileSync(SRC, mutated);
    const failed = (await runSuite()) !== 0;
    if (failed) {
      killed += 1;
    } else {
      survivors.push(mutant);
    }
    console.log(
      `  [${i + 1}/${selected.length}] ${failed ? "killed " : "SURVIVED"} ${mutant.rule.name} @ line ${mutant.line}`,
    );
  }
} finally {
  writeFileSync(SRC, original);
  unlinkSync(BAK);
}

console.log(
  `\nkilled ${killed}/${selected.length} (${selected.length === 0 ? 100 : Math.round((killed / selected.length) * 100)}%)`,
);
if (survivors.length > 0) {
  console.log("survivors:");
  for (const s of survivors)
    console.log(`  ${s.rule.name} @ src/main.ts:${s.line}`);
}

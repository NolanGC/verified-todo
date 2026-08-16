// The single normalization point between machine tables and the generator.
// Machine modules, generated tests, and coverage all speak in these keys.
// The type is structural: the adapter only reads the enumerable edge data, so
// it does not depend on foldkit's full `Machine` type (whose transition/step
// signatures are tied to the concrete state and message unions).

export interface EdgeData {
  readonly from: string;
  readonly messageTag: string;
  readonly target: string;
  readonly guard: { readonly _tag: "Unguarded" | "When" | "Otherwise" };
}

export interface MachineEntry {
  // Module name; drives file names (tests/fills/<name>.fills.ts).
  readonly name: string;
  // Display name; prefixes every generated stub key.
  readonly title: string;
  readonly machine: Readonly<{ edges: ReadonlyArray<EdgeData> }>;
}

// Unguarded edge -> one stub. Guarded (when) edge -> two stubs so the happy
// branch cannot pass alone. Otherwise-fallback -> one stub.
export const stubKeysOf = (entry: MachineEntry): ReadonlyArray<string> =>
  entry.machine.edges.flatMap((edge) => {
    const base = `${entry.title}: ${edge.from} --${edge.messageTag}--> ${edge.target}`;
    switch (edge.guard._tag) {
      case "When":
        return [`${base} [guard Some]`, `${base} [guard None]`];
      case "Otherwise":
        return [`${base} [otherwise]`];
      default:
        return [base];
    }
  });

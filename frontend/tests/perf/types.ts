import type { Message, Model } from "../../src/main";

export interface NodeCountBudget {
  readonly kind: "nodeCount";
  readonly dataClass: "empty" | "many";
  readonly max: number;
}

export interface PatchSizeBudget {
  readonly kind: "patchSize";
  readonly dataClass: "empty" | "manyMounted";
  readonly max: number;
}

export type PerfBudget = NodeCountBudget | PatchSizeBudget;

export interface PerfCase {
  readonly budget: PerfBudget;
  readonly before: () => Model;
  readonly message: (before: Model) => Message;
}

// Keyed the same way as machine edge stubs, with the data class appended:
// "<Title>: <From> --<MessageTag>--> <To> [<dataClass>]".
export type PerfBudgets = Record<string, PerfCase>;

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
  // Responsiveness floor, for edges a user triggers directly. A ceiling alone
  // is satisfied perfectly by doing nothing — a pessimistic handler that waits
  // for the server before touching the model scores 0 mutations and looks
  // *better* than an optimistic one. So user-initiated edges declare a `min`
  // too: this gesture must move something on screen in the same tick it was
  // made, not one network round trip later. See docs/responsiveness-testing.md.
  readonly min?: number;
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

// Hand-authored performance budgets for the TodosData machine's edges. See
// docs/generated-performance-tests.md — budgets are written once per edge
// and reviewed when they change; the generator never infers them.
import { GotTodos } from "../../src/main";
import { dataClasses } from "./dataClasses";
import type { PerfBudgets } from "./types";

export const budgets: PerfBudgets = {
  // The flagship case: rendering 100,000 todos in full produces ~667k
  // VNodes today (measured). No unvirtualized render fits under 2,000 —
  // this only passes once todoListView windows to the visible rows.
  "TodosData: Loading --GotTodos--> Loaded [many]": {
    budget: { kind: "nodeCount", dataClass: "many", max: 2000 },
    before: () => dataClasses.many.build({ loading: true }),
    message: () => GotTodos({ todos: dataClasses.many.todos }),
  },

  "TodosData: Loading --GotTodos--> Loaded [empty]": {
    budget: { kind: "nodeCount", dataClass: "empty", max: 30 },
    before: () => dataClasses.empty.build({ loading: true }),
    message: () => GotTodos({ todos: dataClasses.empty.todos }),
  },
};

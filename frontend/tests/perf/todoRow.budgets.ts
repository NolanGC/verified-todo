// Hand-authored performance budgets for the TodoRow machine's edges. See
// docs/generated-performance-tests.md. All three cases use "manyMounted"
// (2,000 todos, real DOM mount) since patch-size requires an actual patch()
// call — see dataClasses.ts for why that's a smaller scale than "many".
import {
  ClickedDelete,
  ClickedToggle,
  DeletedTodo,
  UpdatedTodo,
} from "../../src/main";
import { dataClasses } from "./dataClasses";
import type { PerfBudgets } from "./types";

const target =
  dataClasses.manyMounted.todos[
    Math.floor(dataClasses.manyMounted.todos.length / 2)
  ];

// A responsiveness floor has to act on a row the user can actually see. Under
// VirtualList only the window near the top is rendered, so a gesture aimed at
// the mid-list `target` can change the model and still produce zero DOM
// mutations — the floor would then be measuring nothing and would fail (or
// pass) for reasons that have nothing to do with responsiveness. Ceilings are
// the opposite: they want an off-screen row, to prove a far-away change stays
// far away. Hence two targets.
const visibleTarget = dataClasses.manyMounted.todos[0];

export const budgets: PerfBudgets = {
  // Toggling one item among 2,000 must only patch that row's own subtree —
  // measured 21 mutations today. A keying mistake that forces a full-list
  // rebuild would blow well past this, at any list size.
  "TodoRow: Toggling --UpdatedTodo--> Viewing [manyMounted]": {
    budget: { kind: "patchSize", dataClass: "manyMounted", max: 40 },
    before: () => dataClasses.manyMounted.build(),
    message: () =>
      UpdatedTodo({ todo: { ...target, completed: !target.completed } }),
  },

  // User-initiated: clicking the checkbox must move the checkbox. The upper
  // bound matches the toggle-applied edge above, since an optimistic toggle
  // patches the same single row's subtree; the floor is what actually has
  // teeth here, because a handler that only fires ToggleTodo and leaves the
  // model alone scores 0 and would sail under any ceiling.
  "TodoRow: Viewing --ClickedToggle--> Toggling [manyMounted]": {
    budget: { kind: "patchSize", dataClass: "manyMounted", max: 40, min: 1 },
    before: () => dataClasses.manyMounted.build(),
    message: () =>
      ClickedToggle({
        id: visibleTarget.id,
        completed: !visibleTarget.completed,
      }),
  },

  // Optimistic hide: the row disappears from `visible` immediately. Under
  // VirtualList, removing one row also shifts `aria-posinset` and
  // `data-virtual-list-item-index` on every row after it within the visible
  // window — bounded by the window size (overscan + viewport), not list
  // size. Measured 21 mutations today (was 1 pre-virtualization).
  "TodoRow: Viewing --ClickedDelete--> Deleting [manyMounted]": {
    budget: { kind: "patchSize", dataClass: "manyMounted", max: 40, min: 1 },
    before: () => dataClasses.manyMounted.build(),
    message: () => ClickedDelete({ id: target.id }),
  },

  // The item is already hidden (in `deleting`) before this edge fires, so
  // confirming the delete changes the underlying array but nothing visible.
  // Measured 0 mutations today.
  "TodoRow: Deleting --DeletedTodo--> Gone [manyMounted]": {
    budget: { kind: "patchSize", dataClass: "manyMounted", max: 5 },
    before: () => dataClasses.manyMounted.build({ deleting: [target.id] }),
    message: () => DeletedTodo({ id: target.id }),
  },
};

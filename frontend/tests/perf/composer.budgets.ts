// Hand-authored performance budgets for the Composer machine's edges. See
// docs/generated-performance-tests.md.
import { TodoId } from "@foldkit/backend";
import { DateTime } from "effect";

import { CreatedTodo, SubmittedNewTodo } from "../../src/main";
import { dataClasses } from "./dataClasses";
import type { PerfBudgets } from "./types";

const createdAt = DateTime.makeUnsafe(0);

export const budgets: PerfBudgets = {
  // User-initiated: submitting a non-empty title must acknowledge the submit
  // immediately. Only the `guard Some` branch carries a floor — `guard None`
  // is the empty-title case, which is *supposed* to be inert, and a floor
  // there would demand feedback for a gesture that was correctly ignored.
  //
  // Measured 70 mutations today: clearing the input, showing "Saving…", and
  // inserting the optimistic row. The ceiling is deliberately near that, not
  // generous, because this cost must not grow with the list — measured 67 at
  // zero rows against 70 at 2,000, i.e. flat. An earlier draft rendered the
  // pending row by wrapping the list in a new container instead of adding a
  // sibling, which changed the element at the list's position and made the
  // differ rebuild the entire VirtualList: 1,705 mutations. This ceiling is
  // what caught that.
  "Composer: Idle --SubmittedNewTodo--> Saving [guard Some] [manyMounted]": {
    budget: { kind: "patchSize", dataClass: "manyMounted", max: 100, min: 1 },
    before: () => dataClasses.manyMounted.build({ newTitle: "Buy milk" }),
    message: () => SubmittedNewTodo(),
  },

  // Retiring the optimistic row and appending the server's real one to a
  // 2,000-item list. Measured 23 mutations today — cheaper than the submit
  // that preceded it, since the input and spinner already settled then.
  "Composer: Saving --CreatedTodo--> Idle [manyMounted]": {
    budget: { kind: "patchSize", dataClass: "manyMounted", max: 60 },
    before: () => dataClasses.manyMounted.build({ pending: "New one" }),
    message: () =>
      CreatedTodo({
        todo: {
          id: TodoId.make(crypto.randomUUID()),
          title: "New one",
          completed: false,
          createdAt,
        },
      }),
  },
};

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
  "Composer: Idle --SubmittedNewTodo--> Saving [guard Some] [manyMounted]": {
    budget: { kind: "patchSize", dataClass: "manyMounted", max: 40, min: 1 },
    before: () => dataClasses.manyMounted.build({ newTitle: "Buy milk" }),
    message: () => SubmittedNewTodo(),
  },

  // Appending one todo to a 2,000-item list, plus clearing the compose
  // input. Measured 69 mutations today.
  "Composer: Saving --CreatedTodo--> Idle [manyMounted]": {
    budget: { kind: "patchSize", dataClass: "manyMounted", max: 150 },
    before: () =>
      dataClasses.manyMounted.build({ creating: true, newTitle: "New one" }),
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

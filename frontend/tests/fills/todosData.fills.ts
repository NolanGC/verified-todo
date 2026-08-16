import { given, message, model, story } from "foldkit/story";
import { expect } from "vitest";

import { FailedFetchTodos, GotTodos, update } from "../../src/main";
import { loggedIn, todo } from "./helpers";

export const fills: Record<string, () => void> = {
  "TodosData: Loading --GotTodos--> Loaded": () => {
    story(
      update,
      given(loggedIn({ isLoading: true })),
      message(GotTodos({ todos: [todo("Buy milk")] })),
      model((m) => {
        if (m._tag !== "LoggedIn") throw new Error("expected LoggedIn");
        expect(m.todos._tag).toBe("TodosLoaded");
        if (m.todos._tag === "TodosLoaded") {
          expect(m.todos.todos).toHaveLength(1);
        }
      }),
    );
  },

  "TodosData: Loading --FailedFetchTodos--> Failed": () => {
    story(
      update,
      given(loggedIn({ isLoading: true })),
      message(FailedFetchTodos({ error: "network" })),
      model((m) => {
        if (m._tag !== "LoggedIn") throw new Error("expected LoggedIn");
        expect(m.todos._tag).toBe("TodosFailed");
        if (m.todos._tag === "TodosFailed") {
          expect(m.todos.error).toBe("network");
        }
      }),
    );
  },
};

import { Command, given, message, model, story } from "foldkit/story";
import { expect } from "vitest";

import {
  ClickedDelete,
  DeletedTodo,
  DeleteTodo,
  FailedDeleteTodo,
  update,
} from "../../src/main";
import { loggedIn, todo } from "./helpers";

export const fills: Record<string, () => void> = {
  "TodoRow: Viewing --ClickedDelete--> Deleting": () => {
    const milk = todo("Buy milk");
    story(
      update,
      given(loggedIn({ todos: [milk] })),
      message(ClickedDelete({ id: milk.id })),
      model((m) => {
        if (m._tag !== "LoggedIn") throw new Error("expected LoggedIn");
        expect(m.deleting).toContain(milk.id);
      }),
      Command.expectExact(DeleteTodo),
      Command.resolve(DeleteTodo, DeletedTodo({ id: milk.id })),
      model((m) => {
        if (m._tag !== "LoggedIn") throw new Error("expected LoggedIn");
        expect(m.deleting).toHaveLength(0);
        expect(m.todos._tag).toBe("TodosLoaded");
        if (m.todos._tag === "TodosLoaded") {
          expect(m.todos.todos).toHaveLength(0);
        }
      }),
    );
  },

  "TodoRow: Deleting --DeletedTodo--> Gone": () => {
    const milk = todo("Buy milk");
    story(
      update,
      given(loggedIn({ todos: [milk], deleting: [milk.id] })),
      message(DeletedTodo({ id: milk.id })),
      model((m) => {
        if (m._tag !== "LoggedIn") throw new Error("expected LoggedIn");
        expect(m.deleting).toHaveLength(0);
        expect(m.todos._tag).toBe("TodosLoaded");
        if (m.todos._tag === "TodosLoaded") {
          expect(m.todos.todos).toHaveLength(0);
        }
      }),
    );
  },

  "TodoRow: Deleting --FailedDeleteTodo--> Viewing": () => {
    const milk = todo("Buy milk");
    story(
      update,
      given(loggedIn({ todos: [milk], deleting: [milk.id] })),
      message(FailedDeleteTodo({ id: milk.id, error: "boom" })),
      model((m) => {
        if (m._tag !== "LoggedIn") throw new Error("expected LoggedIn");
        expect(m.deleting).toHaveLength(0);
        expect(m.actionError._tag).toBe("Some");
        expect(m.todos._tag).toBe("TodosLoaded");
        if (m.todos._tag === "TodosLoaded") {
          expect(m.todos.todos).toHaveLength(1);
        }
      }),
    );
  },
};

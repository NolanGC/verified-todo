import { Command, given, message, model, story } from "foldkit/story";
import { expect } from "vitest";

import {
  ClickedDelete,
  ClickedToggle,
  DeletedTodo,
  DeleteTodo,
  FailedDeleteTodo,
  FailedToggleTodo,
  type Model,
  ToggleTodo,
  update,
  UpdatedTodo,
} from "../../src/main";
import { loggedIn, todo } from "./helpers";

const completedOf = (m: Model, id: string): boolean => {
  if (m._tag !== "LoggedIn") throw new Error("expected LoggedIn");
  if (m.todos._tag !== "TodosLoaded") throw new Error("expected TodosLoaded");
  const found = m.todos.todos.find((t) => t.id === id);
  if (found === undefined) throw new Error(`no todo ${id}`);
  return found.completed;
};

export const fills: Record<string, () => void> = {
  // The optimistic half: the checkbox is already flipped in the model the
  // instant the click is handled, before ToggleTodo has resolved. The perf
  // floor asserts *something* changed; this asserts it was the right thing.
  "TodoRow: Viewing --ClickedToggle--> Toggling": () => {
    const milk = todo("Buy milk");
    story(
      update,
      given(loggedIn({ todos: [milk] })),
      message(ClickedToggle({ id: milk.id, completed: true })),
      model((m) => {
        expect(completedOf(m, milk.id)).toBe(true);
      }),
      Command.expectExact(ToggleTodo),
      Command.resolve(
        ToggleTodo,
        UpdatedTodo({ todo: { ...milk, completed: true } }),
      ),
    );
  },

  // Confirmed: the server's row replaces the optimistic one wholesale, so a
  // server that disagrees still wins.
  "TodoRow: Toggling --UpdatedTodo--> Viewing": () => {
    const milk = todo("Buy milk");
    story(
      update,
      given(loggedIn({ todos: [{ ...milk, completed: true }] })),
      message(UpdatedTodo({ todo: { ...milk, title: "Buy oat milk" } })),
      model((m) => {
        if (m._tag !== "LoggedIn") throw new Error("expected LoggedIn");
        if (m.todos._tag !== "TodosLoaded") throw new Error("expected Loaded");
        expect(m.todos.todos[0].title).toBe("Buy oat milk");
        expect(m.todos.todos[0].completed).toBe(false);
      }),
    );
  },

  // Rejected: the optimistic flip is undone and the failure is surfaced. The
  // rollback is the promise the optimistic update makes; without it the UI
  // keeps showing a change the server refused.
  "TodoRow: Toggling --FailedToggleTodo--> Viewing": () => {
    const milk = todo("Buy milk");
    story(
      update,
      given(loggedIn({ todos: [{ ...milk, completed: true }] })),
      message(
        FailedToggleTodo({ id: milk.id, completed: false, error: "boom" }),
      ),
      model((m) => {
        expect(completedOf(m, milk.id)).toBe(false);
        if (m._tag !== "LoggedIn") throw new Error("expected LoggedIn");
        expect(m.actionError._tag).toBe("Some");
      }),
    );
  },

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

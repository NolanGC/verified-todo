import { Option } from "effect";
import { Command, given, message, model, story } from "foldkit/story";
import { expect } from "vitest";

import {
  CreatedTodo,
  CreateTodo,
  FailedCreateTodo,
  type Model,
  SubmittedNewTodo,
  update,
} from "../../src/main";
import { loggedIn, todo } from "./helpers";

const asLoggedIn = (m: Model) => {
  if (m._tag !== "LoggedIn") throw new Error("expected LoggedIn");
  return m;
};

// A mutation count can't tell "a spinner appeared" from "the user's todo
// appeared" — both are just numbers. These fills assert the content, which is
// the half the responsiveness floor structurally cannot check.
// See docs/responsiveness-testing.md.
export const fills: Record<string, () => void> = {
  "Composer: Idle --SubmittedNewTodo--> Saving [guard Some]": () => {
    const draft = todo("Buy milk");
    story(
      update,
      given(loggedIn({ newTitle: draft.title })),
      message(SubmittedNewTodo()),
      model((m) => {
        const state = asLoggedIn(m);
        // The submitted title is on screen immediately, as a pending row...
        expect(state.pending).toEqual(Option.some("Buy milk"));
        // ...and the compose box is already clear for the next one, rather
        // than holding text that has been submitted.
        expect(state.newTitle).toBe("");
      }),
      Command.expectExact(CreateTodo),
      Command.resolve(CreateTodo, CreatedTodo({ todo: draft })),
      model((m) => {
        const state = asLoggedIn(m);
        expect(state.pending).toEqual(Option.none());
        expect(state.newTitle).toBe("");
        if (state.todos._tag !== "TodosLoaded") throw new Error("not loaded");
        expect(state.todos.todos).toHaveLength(1);
        expect(state.todos.todos[0]?.title).toBe("Buy milk");
      }),
    );
  },

  "Composer: Idle --SubmittedNewTodo--> Saving [guard None]": () => {
    story(
      update,
      given(loggedIn({ newTitle: "   " })),
      message(SubmittedNewTodo()),
      Command.expectNone(),
      model((m) => {
        // Whitespace is not a todo: nothing is shown as pending, and the
        // text stays put rather than being silently swallowed.
        expect(asLoggedIn(m).pending).toEqual(Option.none());
        expect(asLoggedIn(m).newTitle).toBe("   ");
      }),
    );
  },

  // Confirmed: the optimistic row is retired and the server's row takes its
  // place, so the list never shows the same todo twice.
  "Composer: Saving --CreatedTodo--> Idle": () => {
    const draft = todo("Buy milk");
    story(
      update,
      given(loggedIn({ pending: "Buy milk" })),
      message(CreatedTodo({ todo: draft })),
      model((m) => {
        const state = asLoggedIn(m);
        expect(state.pending).toEqual(Option.none());
        if (state.todos._tag !== "TodosLoaded") throw new Error("not loaded");
        expect(state.todos.todos).toHaveLength(1);
        expect(state.todos.todos[0]?.title).toBe("Buy milk");
      }),
    );
  },

  // Rejected: the optimistic row disappears and the text comes back, so the
  // user can retry without retyping. This is the promise the optimistic row
  // makes; without it the create is silently lost.
  "Composer: Saving --FailedCreateTodo--> Failed": () => {
    story(
      update,
      given(loggedIn({ pending: "Buy milk" })),
      message(FailedCreateTodo({ title: "Buy milk", error: "boom" })),
      model((m) => {
        const state = asLoggedIn(m);
        expect(state.pending).toEqual(Option.none());
        expect(state.newTitle).toBe("Buy milk");
        expect(state.actionError).toEqual(Option.some("boom"));
        if (state.todos._tag !== "TodosLoaded") throw new Error("not loaded");
        expect(state.todos.todos).toHaveLength(0);
      }),
    );
  },
};

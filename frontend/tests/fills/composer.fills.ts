import { Command, given, message, model, story } from "foldkit/story";
import { expect } from "vitest";

import {
  CreatedTodo,
  CreateTodo,
  SubmittedNewTodo,
  update,
} from "../../src/main";
import { loggedIn, todo } from "./helpers";

export const fills: Record<string, () => void> = {
  "Composer: Idle --SubmittedNewTodo--> Saving [guard Some]": () => {
    const draft = todo("Buy milk");
    story(
      update,
      given(loggedIn({ newTitle: draft.title })),
      message(SubmittedNewTodo()),
      model((m) => {
        if (m._tag !== "LoggedIn") throw new Error("expected LoggedIn");
        expect(m.creating).toBe(true);
      }),
      Command.expectExact(CreateTodo),
      Command.resolve(CreateTodo, CreatedTodo({ todo: draft })),
      model((m) => {
        if (m._tag !== "LoggedIn") throw new Error("expected LoggedIn");
        expect(m.creating).toBe(false);
        expect(m.newTitle).toBe("");
        expect(m.todos._tag).toBe("TodosLoaded");
        if (m.todos._tag === "TodosLoaded") {
          expect(m.todos.todos).toHaveLength(1);
          expect(m.todos.todos[0]?.title).toBe("Buy milk");
        }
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
        if (m._tag !== "LoggedIn") throw new Error("expected LoggedIn");
        expect(m.creating).toBe(false);
      }),
    );
  },
};

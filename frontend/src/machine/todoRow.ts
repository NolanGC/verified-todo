import { Schema as S } from "effect";
import { ts } from "foldkit/schema";

import {
  ClickedDelete,
  ClickedToggle,
  DeletedTodo,
  FailedDeleteTodo,
  FailedMutateTodo,
  UpdatedTodo,
} from "../main";
import { Machine } from "foldkit/experimental";
import { to } from "foldkit/experimental/machine";

// Control spec for one todo row. The real Model encodes Deleting as the
// `deleting` id list and surfaces failures through `actionError`.

const Viewing = ts("Viewing");
const Toggling = ts("Toggling");
const Deleting = ts("Deleting");
const Gone = ts("Gone");

export const todoRowMachine = Machine.define({
  state: S.Union([Viewing, Toggling, Deleting, Gone]),
  message: S.Union([
    ClickedToggle,
    UpdatedTodo,
    FailedMutateTodo,
    ClickedDelete,
    DeletedTodo,
    FailedDeleteTodo,
  ]),
})({
  initial: Viewing(),
  states: {
    Viewing: {
      on: {
        ClickedToggle: to("Toggling", () => Toggling()),
        ClickedDelete: to("Deleting", () => Deleting()),
      },
    },
    Toggling: {
      on: {
        UpdatedTodo: to("Viewing", () => Viewing()),
        FailedMutateTodo: to("Viewing", () => Viewing()),
      },
    },
    Deleting: {
      on: {
        DeletedTodo: to("Gone", () => Gone()),
        FailedDeleteTodo: to("Viewing", () => Viewing()),
      },
    },
  },
});

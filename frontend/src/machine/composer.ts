import { Schema as S } from "effect";
import { ts } from "foldkit/schema";

import { CreatedTodo, FailedMutateTodo, SubmittedNewTodo } from "../main";
import { Machine } from "foldkit/experimental";
import { to, when } from "foldkit/experimental/machine";

// Control spec for the composer. The real Model encodes these as the
// `creating` / `actionError` fields; story fills assert that mapping.

const Idle = ts("Idle", { draftTitle: S.String });
const Saving = ts("Saving", { draftTitle: S.String });
const Failed = ts("Failed", { draftTitle: S.String, error: S.String });

const titleIsPresent = (state: { readonly draftTitle: string }): boolean =>
  state.draftTitle.trim().length > 0;

export const composerMachine = Machine.define({
  state: S.Union([Idle, Saving, Failed]),
  message: S.Union([SubmittedNewTodo, CreatedTodo, FailedMutateTodo]),
})({
  initial: Idle({ draftTitle: "" }),
  states: {
    Idle: {
      on: {
        SubmittedNewTodo: [
          when(titleIsPresent, "Saving", () => Saving({ draftTitle: "" })),
        ],
      },
    },
    Saving: {
      on: {
        CreatedTodo: to("Idle", () => Idle({ draftTitle: "" })),
        FailedMutateTodo: to("Failed", ({ message }) =>
          Failed({ draftTitle: "", error: message.error }),
        ),
      },
    },
    Failed: {
      on: {
        SubmittedNewTodo: [
          when(titleIsPresent, "Saving", () => Saving({ draftTitle: "" })),
        ],
      },
    },
  },
});

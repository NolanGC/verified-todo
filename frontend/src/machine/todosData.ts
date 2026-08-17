import { Schema as S } from "effect";
import { ts } from "foldkit/schema";

import { FailedFetchTodos, GotTodos } from "../main";
import { Machine } from "foldkit/experimental";
import { to } from "foldkit/experimental/machine";

// Control spec for the remote todos list. The real Model already carries this
// union directly (TodosLoading / TodosFailed / TodosLoaded).

const Loading = ts("Loading");
const Loaded = ts("Loaded");
const Failed = ts("Failed", { error: S.String });

export const todosDataMachine = Machine.define({
  state: S.Union([Loading, Loaded, Failed]),
  message: S.Union([GotTodos, FailedFetchTodos]),
})({
  initial: Loading(),
  states: {
    Loading: {
      on: {
        GotTodos: to("Loaded", () => Loaded()),
        FailedFetchTodos: to("Failed", ({ message }) =>
          Failed({ error: message.error }),
        ),
      },
    },
  },
});

import { TodoId, UserId, type Todo } from "@foldkit/backend";
import { DateTime, Option } from "effect";

import { TodosLoaded, type Model } from "../../src/main";
import { TodosRoute } from "../../src/route";
import { measuredTodoList } from "../support/virtualList";

const createdAt = DateTime.makeUnsafe(0);

export const todo = (title: string, completed = false): Todo => ({
  id: TodoId.make(crypto.randomUUID()),
  title,
  completed,
  createdAt,
});

export interface LoggedInOverrides {
  readonly todos?: ReadonlyArray<Todo>;
  readonly isLoading?: boolean;
  readonly newTitle?: string;
  readonly pending?: string;
  readonly deleting?: ReadonlyArray<string>;
}

export const loggedIn = (overrides: LoggedInOverrides = {}): Model => ({
  _tag: "LoggedIn",
  route: TodosRoute(),
  session: {
    userId: UserId.make("user-ada"),
    email: "ada@example.com",
    name: "Ada",
  },
  todos: overrides.isLoading
    ? { _tag: "TodosLoading" }
    : TodosLoaded({ todos: [...(overrides.todos ?? [])] }),
  newTitle: overrides.newTitle ?? "",
  pending:
    overrides.pending === undefined
      ? Option.none()
      : Option.some(overrides.pending),
  deleting: (overrides.deleting ?? []).map((id) => TodoId.make(id)),
  actionError: Option.none(),
  todoList: measuredTodoList("todo-list"),
});

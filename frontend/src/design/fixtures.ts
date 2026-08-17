// The map from fixture model to OpenPencil frame. The object key IS the
// OpenPencil frame name (design/source/design.fig); the test renders
// view(model) and asserts it matches that frame pixel-for-pixel in one
// pinned renderer.
//
// The FRAME is the source of truth. A fixture is the model data the frame
// shows, so `view(model)` can reproduce the design. When a fixture and a
// frame disagree, fix the fixture to match the frame — never adjust the
// frame to the app. To add a UI state, model it as a frame first.
import { TodoId, UserId, type Todo } from "@foldkit/backend";
import { DateTime, Option } from "effect";

import { TodosFailed, TodosLoaded, TodosLoading, type Model } from "../main";
import { TodosRoute } from "../route";
import { measuredTodoList } from "../../tests/support/virtualList";

export const SESSION = {
  userId: UserId.make("user-ada"),
  email: "ada@example.com",
  name: "Ada",
};

const createdAt = DateTime.makeUnsafe(0);

// Mirrors design/spec/todos_in_loaded_many@1440.jsx: seven todos, three done.
const todos: readonly Todo[] = [
  {
    id: TodoId.make("00000000-0000-4000-8000-000000000001"),
    title: "Draft the quotient coverage argument",
    completed: false,
    createdAt,
  },
  {
    id: TodoId.make("00000000-0000-4000-8000-000000000002"),
    title: "Wire StyleX into the vitest config",
    completed: true,
    createdAt,
  },
  {
    id: TodoId.make("00000000-0000-4000-8000-000000000003"),
    title: "Export Paper frames for the todos route",
    completed: false,
    createdAt,
  },
  {
    id: TodoId.make("00000000-0000-4000-8000-000000000004"),
    title: "Write frameKey exhaustiveness test",
    completed: false,
    createdAt,
  },
  {
    id: TodoId.make("00000000-0000-4000-8000-000000000005"),
    title: "Pin the NixOS image for Playwright",
    completed: true,
    createdAt,
  },
  {
    id: TodoId.make("00000000-0000-4000-8000-000000000006"),
    title: "Normalize the machine table adapter",
    completed: false,
    createdAt,
  },
  {
    id: TodoId.make("00000000-0000-4000-8000-000000000007"),
    title: "Seed design tokens from Paper",
    completed: true,
    createdAt,
  },
];

const baseModel = (): Omit<Extract<Model, { _tag: "LoggedIn" }>, "todos"> => ({
  _tag: "LoggedIn",
  route: TodosRoute(),
  session: SESSION,
  newTitle: "",
  pending: Option.none(),
  deleting: [],
  actionError: Option.none(),
  todoList: measuredTodoList("todo-list"),
});

export const FIXTURES = {
  "todos_in_loaded_many@1440": (): Model => ({
    ...baseModel(),
    todos: TodosLoaded({ todos }),
  }),

  "todos_in_loading@1440": (): Model => ({
    ...baseModel(),
    todos: TodosLoading(),
  }),

  "todos_in_empty@1440": (): Model => ({
    ...baseModel(),
    todos: TodosLoaded({ todos: [] }),
  }),

  "todos_in_failed@1440": (): Model => ({
    ...baseModel(),
    todos: TodosFailed({ error: "Failed to load todos." }),
  }),
} as const;

export type FrameKey = keyof typeof FIXTURES;

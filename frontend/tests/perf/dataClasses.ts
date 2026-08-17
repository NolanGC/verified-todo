// Model builders for performance data classes. Distinct from
// src/design/fixtures.ts (which maps 1:1 to OpenPencil frames for pixel
// tests) — these exist purely to stress node-count and patch-size budgets.
//
// "many" is deliberately adversarial (100,000 todos), and `todoList` is
// built already `Measured` (see tests/support/virtualList.ts) so `view()`
// actually windows it via VirtualList rather than rendering an empty
// container — the node-count budget is only meaningful if the render it
// measures is the real windowed one. It's cheap because node-count tests
// only ever call `view()` (a VNode-tree walk), never mount to real DOM.
//
// Patch-size budgets need an actual DOM mount to run a real patch() against
// (see patchCounter.ts), and mounting 100,000 real nodes measured ~20s —
// intractable for a test suite. "manyMounted" (2,000 todos) is still ~400x
// past any sane locality budget, so a full-list-rebuild regression is caught
// just as reliably, at a mount cost of ~250ms.
import { TodoId, UserId, type Todo } from "@foldkit/backend";
import { DateTime, Option } from "effect";

import { TodosLoaded, TodosLoading, type Model } from "../../src/main";
import { TodosRoute } from "../../src/route";
import { measuredTodoList } from "../support/virtualList";

const createdAt = DateTime.makeUnsafe(0);

const session = {
  userId: UserId.make("user-ada"),
  email: "ada@example.com",
  name: "Ada",
};

const makeTodos = (count: number): ReadonlyArray<Todo> =>
  Array.from({ length: count }, (_, i) => ({
    id: TodoId.make(crypto.randomUUID()),
    title: `Todo #${i}`,
    completed: i % 3 === 0,
    createdAt,
  }));

export interface ModelOverrides {
  readonly todos?: ReadonlyArray<Todo>;
  readonly loading?: boolean;
  readonly newTitle?: string;
  readonly pending?: string;
  readonly deleting?: ReadonlyArray<TodoId>;
}

const buildModel = (overrides: ModelOverrides): Model => ({
  _tag: "LoggedIn",
  route: TodosRoute(),
  session,
  todos: overrides.loading
    ? TodosLoading()
    : TodosLoaded({ todos: overrides.todos ?? [] }),
  newTitle: overrides.newTitle ?? "",
  pending:
    overrides.pending === undefined
      ? Option.none()
      : Option.some(overrides.pending),
  deleting: overrides.deleting ?? [],
  actionError: Option.none(),
  todoList: measuredTodoList("todo-list"),
});

export type DataClass = "empty" | "many" | "manyMounted";

const MANY_COUNT = 100_000;
const MANY_MOUNTED_COUNT = 2_000;

// A single realized todos array per (mounted) data class, built once and
// reused, since building 100k rows per test would multiply the already
// significant `view()` cost across every case that needs it.
const manyTodos = makeTodos(MANY_COUNT);
const manyMountedTodos = makeTodos(MANY_MOUNTED_COUNT);

export const dataClasses: Record<
  DataClass,
  {
    readonly todos: ReadonlyArray<Todo>;
    readonly build: (overrides?: Omit<ModelOverrides, "todos">) => Model;
  }
> = {
  empty: {
    todos: [],
    build: (overrides = {}) => buildModel({ ...overrides, todos: [] }),
  },
  many: {
    todos: manyTodos,
    build: (overrides = {}) => buildModel({ ...overrides, todos: manyTodos }),
  },
  manyMounted: {
    todos: manyMountedTodos,
    build: (overrides = {}) =>
      buildModel({ ...overrides, todos: manyMountedTodos }),
  },
};

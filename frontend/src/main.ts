import { Todo, TodoId } from "@foldkit/backend";
import * as VirtualList from "@foldkit/ui/virtualList";
import * as stylex from "@stylexjs/stylex";
import { Array, Effect, Match as M, Option, Schema as S } from "effect";
import { Command, Runtime } from "foldkit";
import { type Document, type Html, type HtmlBuilder } from "foldkit/html";
import { m } from "foldkit/message";
import { UrlRequest, load, pushUrl, replaceUrl } from "foldkit/navigation";
import { ts } from "foldkit/schema";
import * as Subscription from "foldkit/subscription";
import { evo } from "foldkit/struct";
import { Url, toString as urlToString } from "foldkit/url";

import {
  CheckSession,
  ClearSession,
  CompletedSessionPersistence,
  CompletedSignOut,
  FailedCheckSession,
  GotSession,
  SaveSession,
  Session,
  SignOut,
  readStoredSession,
} from "./auth";
import { API_URL } from "./config";
import { Login } from "./page";
import {
  AppRoute,
  homeRouter,
  loginRouter,
  todosRouter,
  urlToAppRoute,
} from "./route";
import { shared, sx } from "./style";
import {
  breakpoints,
  colors,
  fontSize,
  fontWeight,
  layout,
  lineHeight,
  radius,
  space,
} from "./tokens.stylex";

const APP_NAME = "verified-todo";

// Height of one rendered todo row, in px: content (18px, matching
// todoRow's line height) plus the same 24px pitch styles.todoList used to
// apply via `gap`. VirtualList needs a single fixed number up front — see
// todoRow's `alignSelf: "start"` for how the content stays flush at the
// top of that slot instead of centering, to keep the pitch identical to
// the pre-virtualization gap-based layout.
export const TODO_ROW_HEIGHT_PX = 42;

// MODEL

// Fetched after login, so modelled as remote data.
export const TodosLoading = ts("TodosLoading");
export const TodosFailed = ts("TodosFailed", { error: S.String });
export const TodosLoaded = ts("TodosLoaded", { todos: S.Array(Todo) });

const TodosState = S.Union([TodosLoading, TodosFailed, TodosLoaded]);
type TodosState = typeof TodosState.Type;

// Todo state only exists when logged in.
export const LoggedOut = ts("LoggedOut", {
  route: AppRoute,
  loginPage: Login.Model,
});
export type LoggedOut = typeof LoggedOut.Type;

export const LoggedIn = ts("LoggedIn", {
  route: AppRoute,
  session: Session,
  todos: TodosState,
  newTitle: S.String,
  // Title of a create that's in flight. It renders immediately as an
  // optimistic row and goes back into the input if the server rejects it.
  // Its presence also disables the form, so a double submit can't insert
  // twice. A single slot suffices because a submit is refused while one is
  // already pending.
  pending: S.Option(S.String),
  // Ids whose delete is in flight; hidden by the list view. The todo stays
  // in `todos`, so a failure restores the row in place.
  deleting: S.Array(TodoId),
  // Latest failed mutation (create/toggle/delete); cleared on the next edit.
  actionError: S.Option(S.String),
  todoList: VirtualList.Model,
});
export type LoggedIn = typeof LoggedIn.Type;

export const Model = S.Union([LoggedOut, LoggedIn]);
export type Model = typeof Model.Type;

// MESSAGE

export const CompletedNavigateInternal = m("CompletedNavigateInternal");
export const CompletedLoadExternal = m("CompletedLoadExternal");
export const ClickedLink = m("ClickedLink", {
  request: UrlRequest,
});
export const ChangedUrl = m("ChangedUrl", { url: Url });
export const GotTodos = m("GotTodos", { todos: S.Array(Todo) });
export const FailedFetchTodos = m("FailedFetchTodos", { error: S.String });
export const UpdatedNewTitle = m("UpdatedNewTitle", { value: S.String });
export const SubmittedNewTodo = m("SubmittedNewTodo");
export const CreatedTodo = m("CreatedTodo", { todo: Todo });
export const ClickedToggle = m("ClickedToggle", {
  id: TodoId,
  completed: S.Boolean,
});
export const UpdatedTodo = m("UpdatedTodo", { todo: Todo });
export const ClickedDelete = m("ClickedDelete", { id: TodoId });
export const DeletedTodo = m("DeletedTodo", { id: TodoId });
// Create carries the title so the optimistic row can be dropped and the text
// handed back to the input the user typed it into.
export const FailedCreateTodo = m("FailedCreateTodo", {
  title: S.String,
  error: S.String,
});
// Delete carries the id so the optimistically hidden row can be restored.
export const FailedDeleteTodo = m("FailedDeleteTodo", {
  id: TodoId,
  error: S.String,
});
// Toggle carries the id and the value to put back, so the optimistically
// flipped checkbox can be restored. `completed` here is the PRE-click value,
// not the one that was attempted.
export const FailedToggleTodo = m("FailedToggleTodo", {
  id: TodoId,
  completed: S.Boolean,
  error: S.String,
});
export const GotLoginMessage = m("GotLoginMessage", {
  message: Login.Message,
});
export const ClickedSignOut = m("ClickedSignOut");
export const GotVirtualListMessage = m("GotVirtualListMessage", {
  message: VirtualList.Message,
});

export const Message = S.Union([
  CompletedNavigateInternal,
  CompletedLoadExternal,
  ClickedLink,
  ChangedUrl,
  GotTodos,
  FailedFetchTodos,
  UpdatedNewTitle,
  SubmittedNewTodo,
  CreatedTodo,
  ClickedToggle,
  UpdatedTodo,
  ClickedDelete,
  DeletedTodo,
  FailedCreateTodo,
  FailedDeleteTodo,
  FailedToggleTodo,
  GotLoginMessage,
  ClickedSignOut,
  GotVirtualListMessage,
  GotSession,
  FailedCheckSession,
  CompletedSignOut,
  CompletedSessionPersistence,
]);
export type Message = typeof Message.Type;

// FLAGS

export const Flags = S.Struct({
  maybeSession: S.Option(Session),
});
export type Flags = typeof Flags.Type;

// The localStorage copy gives an instant logged-in first paint; the cookie
// checked by `CheckSession` is the authority.
export const flags: Effect.Effect<Flags> = readStoredSession.pipe(
  Effect.map((maybeSession) => Flags.make({ maybeSession })),
);

// INIT

const initLoggedOut = (route: AppRoute, checkingSession: boolean): LoggedOut =>
  LoggedOut({
    route,
    loginPage: Login.init(checkingSession),
  });

const initLoggedIn = (route: AppRoute, session: Session): LoggedIn =>
  LoggedIn({
    route,
    session,
    todos: TodosLoading(),
    newTitle: "",
    pending: Option.none(),
    deleting: [],
    actionError: Option.none(),
    todoList: VirtualList.init({
      id: "todo-list",
      rowHeightPx: TODO_ROW_HEIGHT_PX,
    }),
  });

export const init: Runtime.RoutingApplicationInit<Model, Message, Flags> = (
  flags,
  url,
) => {
  const route = urlToAppRoute(url);

  return Option.match(flags.maybeSession, {
    onNone: () =>
      route._tag === "Todos"
        ? ([
            initLoggedOut(LoginRouteValue, true),
            [RedirectToLogin(), CheckSession()],
          ] as const)
        : ([initLoggedOut(route, true), [CheckSession()]] as const),
    onSome: (session) =>
      route._tag === "Login"
        ? ([
            initLoggedIn(TodosRouteValue, session),
            [RedirectToTodos(), FetchTodos(), CheckSession()],
          ] as const)
        : ([
            initLoggedIn(route, session),
            [FetchTodos(), CheckSession()],
          ] as const),
  });
};

const LoginRouteValue: AppRoute = { _tag: "Login" };
const TodosRouteValue: AppRoute = { _tag: "Todos" };
const HomeRouteValue: AppRoute = { _tag: "Home" };

// COMMAND

const NavigateInternal = Command.define("NavigateInternal", {
  args: { url: S.String },
  messages: [CompletedNavigateInternal],
  execute: ({ url }) =>
    pushUrl(url).pipe(Effect.as(CompletedNavigateInternal())),
});

const LoadExternal = Command.define("LoadExternal", {
  args: { href: S.String },
  messages: [CompletedLoadExternal],
  execute: ({ href }) => load(href).pipe(Effect.as(CompletedLoadExternal())),
});

const RedirectToLogin = Command.define("RedirectToLogin", {
  messages: [CompletedNavigateInternal],
  execute: replaceUrl(loginRouter()).pipe(
    Effect.as(CompletedNavigateInternal()),
  ),
});

const RedirectToTodos = Command.define("RedirectToTodos", {
  messages: [CompletedNavigateInternal],
  execute: replaceUrl(todosRouter()).pipe(
    Effect.as(CompletedNavigateInternal()),
  ),
});

const RedirectToHome = Command.define("RedirectToHome", {
  messages: [CompletedNavigateInternal],
  execute: replaceUrl(homeRouter()).pipe(
    Effect.as(CompletedNavigateInternal()),
  ),
});

// Cookie-authenticated across an origin split, so every call is credentialed.
// Error bodies are plain text and double as the user-facing message.
const apiFetch = (path: string, init?: RequestInit) =>
  Effect.tryPromise(async () => {
    const response = await fetch(new URL(path, API_URL), {
      credentials: "include",
      ...init,
    });
    const text = await response.text();
    return { response, text };
  });

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
};

const errorMessage = (
  response: Response,
  text: string,
  fallback: string,
): string =>
  text.trim().length > 0 && !response.ok
    ? text.trim()
    : `${fallback} (${response.status})`;

const jsonInit = (method: string, payload: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(payload),
});

const decodeTodos = S.decodeUnknownOption(S.Array(Todo));
const decodeTodo = S.decodeUnknownOption(Todo);

export const FetchTodos = Command.define("FetchTodos", {
  messages: [GotTodos, FailedFetchTodos],
  execute: apiFetch("/api/todos").pipe(
    Effect.map(({ response, text }) =>
      Option.match(response.ok ? decodeTodos(parseJson(text)) : Option.none(), {
        onNone: () =>
          FailedFetchTodos({
            error: errorMessage(response, text, "Failed to load todos."),
          }),
        onSome: (todos) => GotTodos({ todos }),
      }),
    ),
    Effect.catch((error) =>
      Effect.succeed(FailedFetchTodos({ error: String(error) })),
    ),
  ),
});

export const CreateTodo = Command.define("CreateTodo", {
  args: { title: S.String },
  messages: [CreatedTodo, FailedCreateTodo],
  execute: ({ title }) =>
    apiFetch("/api/todos", jsonInit("POST", { title })).pipe(
      Effect.map(({ response, text }) =>
        Option.match(
          response.ok ? decodeTodo(parseJson(text)) : Option.none(),
          {
            onNone: () =>
              FailedCreateTodo({
                title,
                error: errorMessage(response, text, "Failed to add the todo."),
              }),
            onSome: (todo) => CreatedTodo({ todo }),
          },
        ),
      ),
      Effect.catch((error) =>
        Effect.succeed(FailedCreateTodo({ title, error: String(error) })),
      ),
    ),
});

// `completed` is the value the click is asking for, so the value to restore on
// failure is its negation — the row is only ever flipped from one to the other.
export const ToggleTodo = Command.define("ToggleTodo", {
  args: { id: TodoId, completed: S.Boolean },
  messages: [UpdatedTodo, FailedToggleTodo],
  execute: ({ completed, id }) =>
    apiFetch(`/api/todos/${id}`, jsonInit("PATCH", { completed })).pipe(
      Effect.map(({ response, text }) =>
        Option.match(
          response.ok ? decodeTodo(parseJson(text)) : Option.none(),
          {
            onNone: () =>
              FailedToggleTodo({
                id,
                completed: !completed,
                error: errorMessage(
                  response,
                  text,
                  "Failed to update the todo.",
                ),
              }),
            onSome: (todo) => UpdatedTodo({ todo }),
          },
        ),
      ),
      Effect.catch((error) =>
        Effect.succeed(
          FailedToggleTodo({ id, completed: !completed, error: String(error) }),
        ),
      ),
    ),
});

export const DeleteTodo = Command.define("DeleteTodo", {
  args: { id: TodoId },
  messages: [DeletedTodo, FailedDeleteTodo],
  execute: ({ id }) =>
    apiFetch(`/api/todos/${id}`, { method: "DELETE" }).pipe(
      Effect.map(({ response, text }) =>
        response.ok
          ? DeletedTodo({ id })
          : FailedDeleteTodo({
              id,
              error: errorMessage(response, text, "Failed to delete the todo."),
            }),
      ),
      Effect.catch((error) =>
        Effect.succeed(FailedDeleteTodo({ id, error: String(error) })),
      ),
    ),
});

// UPDATE

type UpdateReturn = readonly [
  Model,
  ReadonlyArray<Command.Command<Message, never, never>>,
];
const withUpdateReturn = M.withReturnType<UpdateReturn>();

// Entering the logged-in world from anywhere: land on the todo list,
// persist the profile cache, and load it.
const enterLoggedIn = (session: Session): UpdateReturn => [
  initLoggedIn(TodosRouteValue, session),
  [SaveSession({ session }), RedirectToTodos(), FetchTodos()],
];

const leaveLoggedIn = (): UpdateReturn => [
  initLoggedOut(HomeRouteValue, false),
  [ClearSession(), RedirectToHome()],
];

// Used by both halves of an optimistic toggle: the click writes the intended
// value straight into the model, and a rejection writes the old one back.
const setCompleted = (
  state: TodosState,
  id: TodoId,
  completed: boolean,
): TodosState =>
  state._tag === "TodosLoaded"
    ? TodosLoaded({
        todos: Array.map(state.todos, (existing) =>
          existing.id === id ? { ...existing, completed } : existing,
        ),
      })
    : state;

const replaceTodo = (state: TodosState, todo: Todo): TodosState =>
  state._tag === "TodosLoaded"
    ? TodosLoaded({
        todos: Array.map(state.todos, (existing) =>
          existing.id === todo.id ? todo : existing,
        ),
      })
    : state;

export const update = (model: Model, message: Message): UpdateReturn =>
  M.value(message).pipe(
    withUpdateReturn,
    M.tagsExhaustive({
      CompletedNavigateInternal: () => [model, []],
      CompletedLoadExternal: () => [model, []],
      CompletedSessionPersistence: () => [model, []],

      ClickedLink: ({ request }) =>
        M.value(request).pipe(
          withUpdateReturn,
          M.tagsExhaustive({
            Internal: ({ url }) => [
              model,
              [NavigateInternal({ url: urlToString(url) })],
            ],
            External: ({ href }) => [model, [LoadExternal({ href })]],
          }),
        ),

      ChangedUrl: ({ url }) => {
        const route = urlToAppRoute(url);

        if (model._tag === "LoggedOut") {
          // The todo list is gated; everything else is browsable while
          // logged out.
          return route._tag === "Todos"
            ? [model, [RedirectToLogin()]]
            : [evo(model, { route: () => route }), []];
        }

        if (route._tag === "Login") {
          return [model, [RedirectToTodos()]];
        }

        return [evo(model, { route: () => route }), []];
      },

      GotSession: ({ maybeSession }) =>
        M.value(model).pipe(
          withUpdateReturn,
          M.tagsExhaustive({
            LoggedOut: (loggedOut) =>
              Option.match(maybeSession, {
                onNone: (): UpdateReturn => [
                  evo(loggedOut, {
                    loginPage: (loginPage) =>
                      Login.setCheckingSession(loginPage, false),
                  }),
                  [],
                ],
                onSome: (session) => enterLoggedIn(session),
              }),
            LoggedIn: (loggedIn) =>
              Option.match(maybeSession, {
                // The cookie is gone or expired: the cached profile lied.
                onNone: () => leaveLoggedIn(),
                onSome: (session): UpdateReturn => [
                  evo(loggedIn, { session: () => session }),
                  [SaveSession({ session })],
                ],
              }),
          }),
        ),

      // A network failure isn't evidence the session is invalid, so stay
      // put; gated requests will surface real 401s on their own.
      FailedCheckSession: () =>
        model._tag === "LoggedOut"
          ? [
              evo(model, {
                loginPage: (loginPage) =>
                  Login.setCheckingSession(loginPage, false),
              }),
              [],
            ]
          : [model, []],

      GotLoginMessage: ({ message }) => {
        // The submodel signals a completed sign-in/up; the transition out
        // of LoggedOut belongs to the app, so intercept it here.
        if (message._tag === "SucceededAuth") {
          return enterLoggedIn(message.session);
        }
        if (model._tag !== "LoggedOut") return [model, []];
        const [loginPage, commands] = Login.update(model.loginPage, message);
        return [
          evo(model, { loginPage: () => loginPage }),
          Command.mapMessages(commands, (message) =>
            GotLoginMessage({ message }),
          ),
        ];
      },

      ClickedSignOut: () => [model, [SignOut()]],
      CompletedSignOut: () => leaveLoggedIn(),

      GotVirtualListMessage: ({ message }) => {
        if (model._tag !== "LoggedIn") return [model, []];
        const [todoList, commands] = VirtualList.update(
          model.todoList,
          message,
        );
        return [
          evo(model, { todoList: () => todoList }),
          Command.mapMessages(commands, (message) =>
            GotVirtualListMessage({ message }),
          ),
        ];
      },

      GotTodos: ({ todos }) =>
        model._tag === "LoggedIn"
          ? [evo(model, { todos: () => TodosLoaded({ todos }) }), []]
          : [model, []],

      FailedFetchTodos: ({ error }) =>
        model._tag === "LoggedIn"
          ? [evo(model, { todos: () => TodosFailed({ error }) }), []]
          : [model, []],

      UpdatedNewTitle: ({ value }) =>
        model._tag === "LoggedIn"
          ? [
              evo(model, {
                newTitle: () => value,
                actionError: () => Option.none(),
              }),
              [],
            ]
          : [model, []],

      // Show the row now, ask the server after. The input clears in the same
      // tick so the compose box is ready for the next todo instead of holding
      // text that has already been submitted.
      SubmittedNewTodo: () => {
        if (model._tag !== "LoggedIn" || Option.isSome(model.pending)) {
          return [model, []];
        }
        const title = model.newTitle.trim();
        if (title.length === 0) return [model, []];
        return [
          evo(model, {
            pending: () => Option.some(title),
            newTitle: () => "",
            actionError: () => Option.none(),
          }),
          [CreateTodo({ title })],
        ];
      },

      CreatedTodo: ({ todo }) =>
        model._tag === "LoggedIn"
          ? [
              evo(model, {
                todos: (todos) =>
                  todos._tag === "TodosLoaded"
                    ? TodosLoaded({ todos: [...todos.todos, todo] })
                    : todos,
                pending: () => Option.none(),
              }),
              [],
            ]
          : [model, []],

      // Flip the checkbox now, ask the server after. Without this the row
      // doesn't move until the response lands, which reads as a dead click —
      // see docs/responsiveness-testing.md.
      ClickedToggle: ({ completed, id }) =>
        model._tag === "LoggedIn"
          ? [
              evo(model, {
                todos: (todos) => setCompleted(todos, id, completed),
                actionError: () => Option.none(),
              }),
              [ToggleTodo({ id, completed })],
            ]
          : [model, []],

      UpdatedTodo: ({ todo }) =>
        model._tag === "LoggedIn"
          ? [evo(model, { todos: (todos) => replaceTodo(todos, todo) }), []]
          : [model, []],

      // Hide the row now, ask the server after.
      ClickedDelete: ({ id }) => {
        if (model._tag !== "LoggedIn" || model.deleting.includes(id)) {
          return [model, []];
        }
        return [
          evo(model, {
            deleting: (deleting) => [...deleting, id],
            actionError: () => Option.none(),
          }),
          [DeleteTodo({ id })],
        ];
      },

      // Confirmed: drop the todo for real and stop tracking it.
      DeletedTodo: ({ id }) =>
        model._tag === "LoggedIn"
          ? [
              evo(model, {
                todos: (todos) =>
                  todos._tag === "TodosLoaded"
                    ? TodosLoaded({
                        todos: Array.filter(
                          todos.todos,
                          (todo) => todo.id !== id,
                        ),
                      })
                    : todos,
                deleting: (deleting) =>
                  Array.filter(deleting, (pending) => pending !== id),
              }),
              [],
            ]
          : [model, []],

      // Rejected: forget the optimistic hide and the row reappears where it
      // was, because the todo itself was never removed from `todos`.
      FailedDeleteTodo: ({ error, id }) =>
        model._tag === "LoggedIn"
          ? [
              evo(model, {
                deleting: (deleting) =>
                  Array.filter(deleting, (pending) => pending !== id),
                actionError: () => Option.some(error),
              }),
              [],
            ]
          : [model, []],

      // Rejected: put the checkbox back the way the user found it, and say why.
      FailedToggleTodo: ({ completed, error, id }) =>
        model._tag === "LoggedIn"
          ? [
              evo(model, {
                todos: (todos) => setCompleted(todos, id, completed),
                actionError: () => Option.some(error),
              }),
              [],
            ]
          : [model, []],

      // Rejected: drop the optimistic row and hand the text back, unless the
      // user has already started typing the next one.
      FailedCreateTodo: ({ error, title }) =>
        model._tag === "LoggedIn"
          ? [
              evo(model, {
                pending: () => Option.none(),
                newTitle: (current) => (current.length === 0 ? title : current),
                actionError: () => Option.some(error),
              }),
              [],
            ]
          : [model, []],
    }),
  );

// SUBSCRIPTIONS

// Only used when `when` is false (LoggedOut); TypeScript still needs
// `toChildModel` to type-check for the whole Model union.
const fallbackVirtualListModel = VirtualList.init({
  id: "todo-list",
  rowHeightPx: TODO_ROW_HEIGHT_PX,
});

export const subscriptions: Subscription.Subscriptions<Model, Message> =
  Subscription.lift({
    todoListContainerEvents: VirtualList.subscriptions.containerEvents,
  })({
    when: (model: Model) => model._tag === "LoggedIn",
    toChildModel: (model: Model) =>
      model._tag === "LoggedIn" ? model.todoList : fallbackVirtualListModel,
    toParentMessage: (message) => GotVirtualListMessage({ message }),
  });

export const managedResources = undefined;

// VIEW

const styles = stylex.create({
  nav: {
    borderBottomWidth: "1px",
    borderBottomStyle: "solid",
    borderBottomColor: colors.divider,
  },

  navBar: {
    marginInline: "auto",
    display: "flex",
    maxWidth: layout.wide,
    alignItems: "center",
    gap: space.sm,
    paddingInline: { default: space.md, [breakpoints.sm]: space.lg },
    paddingBlock: space.md,
  },

  brand: {
    marginInlineEnd: { default: space.sm, [breakpoints.sm]: space.lg },
    flexShrink: 0,
    fontSize: fontSize.sm,
    lineHeight: lineHeight.sm,
    fontWeight: fontWeight.bold,
    textTransform: "uppercase",
    color: colors.textMuted,
  },

  navLinks: {
    display: "flex",
    minWidth: 0,
    flexGrow: 1,
    alignItems: "center",
    gap: space.xxs,
  },

  navLink: {
    paddingInline: space.md,
    paddingBlock: space.sm,
    fontSize: fontSize.sm,
    lineHeight: lineHeight.sm,
    fontWeight: fontWeight.medium,
  },

  // Merged last-wins over `navLink`.
  navLinkActive: {
    backgroundColor: colors.surfaceHover,
    color: colors.text,
  },

  navLinkIdle: {
    backgroundColor: { default: null, ":hover": colors.surface },
    color: { default: colors.textMuted, ":hover": colors.textHover },
  },

  navAccount: {
    marginInlineStart: { default: space.sm, [breakpoints.sm]: "auto" },
    display: "flex",
    flexShrink: 0,
    alignItems: "center",
    gap: { default: space.sm, [breakpoints.sm]: space.md },
  },

  navUser: {
    display: { default: "none", [breakpoints.sm]: "inline" },
    fontSize: fontSize.sm,
    lineHeight: lineHeight.sm,
    color: colors.textMuted,
  },

  // Recessed counterpart to `shared.button`; sign-out and per-todo delete.
  mutedButton: {
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: colors.borderControl,
    backgroundColor: {
      default: colors.surface,
      ":hover": colors.surfaceHover,
    },
    fontSize: fontSize.sm,
    lineHeight: lineHeight.sm,
  },

  signOutButton: {
    paddingInline: { default: space.sm, [breakpoints.sm]: space.md },
    paddingBlock: space.xs,
    fontWeight: fontWeight.medium,
    color: colors.textControl,
  },

  landing: {
    marginInline: "auto",
    maxWidth: layout.prose,
  },

  landingHeading: {
    fontSize: fontSize.xl3,
    lineHeight: lineHeight.xl3,
    fontWeight: fontWeight.bold,
  },

  landingBody: {
    marginTop: space.md,
    color: colors.textMuted,
  },

  landingLink: {
    marginTop: space.xxl,
    display: "inline-block",
    textDecorationLine: "underline",
    textUnderlineOffset: "4px",
  },

  // === Todos page (mirrors design/spec/todos_in_loaded_many@1440.html) ===

  todosPage: {
    minHeight: "100vh",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    backgroundColor: colors.page,
    color: colors.text,
    padding: "96px",
    fontSynthesis: "none",
    WebkitFontSmoothing: "antialiased",
    MozOsxFontSmoothing: "grayscale",
  },

  todosColumn: {
    width: "560px",
    display: "flex",
    flexDirection: "column",
    gap: "48px",
  },

  todosHeader: {
    height: "20px",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    width: "100%",
  },

  wordmark: {
    color: colors.text,
    fontSize: fontSize.base, // 16px
    lineHeight: lineHeight.sm, // 20px
    fontWeight: fontWeight.medium,
  },

  headerRight: {
    display: "flex",
    alignItems: "center",
    gap: space.lg, // 16px
  },

  count: {
    color: colors.textMuted,
    fontSize: "13px",
    lineHeight: "16px",
  },

  signOut: {
    padding: 0,
    backgroundColor: "transparent",
    borderWidth: 0,
    color: colors.textMuted,
    fontSize: "13px",
    lineHeight: "16px",
    appearance: "none",
    cursor: "pointer",
  },

  compose: {
    height: "20px",
    display: "flex",
    alignItems: "center",
    gap: space.md, // 12px
    width: "100%",
  },

  composeField: {
    display: "flex",
    alignItems: "center",
    gap: space.md, // 12px
    minWidth: 0,
    flexGrow: 1,
  },

  composePlus: {
    color: colors.textMuted,
    fontSize: fontSize.base, // 16px
    lineHeight: lineHeight.sm, // 20px
    flexShrink: 0,
  },

  composeInput: {
    minWidth: 0,
    flexGrow: 1,
    borderWidth: 0,
    backgroundColor: "transparent",
    color: colors.text,
    fontSize: "15px",
    lineHeight: "18px",
    padding: 0,
    outlineStyle: "none",
    "::placeholder": { color: colors.textMuted },
  },

  composeSaving: {
    color: colors.textFaint,
    fontSize: "13px",
    lineHeight: "20px",
    flexShrink: 0,
  },

  actionError: {
    color: colors.textDanger,
    fontSize: "14px",
    lineHeight: "20px",
  },

  status: {
    color: colors.textMuted,
    fontSize: "15px",
    lineHeight: "18px",
  },

  listError: {
    color: colors.textDanger,
    fontSize: "15px",
    lineHeight: "18px",
  },

  // Passed as VirtualList's containerClassName (a raw className string, not
  // via `sx`) since it renders its own <ul> — see todoListView. maxHeight
  // (not height) lets the list size to its content up to that ceiling, only
  // scrolling internally past it, rather than always reserving empty space.
  todoListContainer: {
    width: "100%",
    maxHeight: "600px",
  },
  todoRowPending: {
    // Matches the fixed row pitch VirtualList gives committed rows
    // (TODO_ROW_HEIGHT_PX), so the optimistic row doesn't jump when the
    // server's version replaces it.
    height: "42px",
    // Super subtle: a faint wash and slightly dimmed text read as "not
    // committed yet" without announcing itself as a warning.
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    opacity: 0.6,
  },

  todoRow: {
    display: "flex",
    alignItems: "center",
    gap: space.lg, // 16px
    width: "100%",
    // Grid's default is stretch/center; this keeps content flush at the
    // top of VirtualList's fixed-height row cell instead.
    alignSelf: "start",
  },

  todoCheckbox: {
    width: "16px",
    height: "16px",
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 0,
    borderWidth: "1.5px",
    borderStyle: "solid",
    borderColor: colors.borderControl,
    borderRadius: radius.full,
    backgroundColor: "transparent",
    appearance: "none",
    cursor: "pointer",
  },

  todoCheckboxDone: {
    borderWidth: 0,
    backgroundColor: colors.text,
  },

  checkIcon: {
    color: colors.page,
    fontSize: "10px",
    lineHeight: "12px",
    fontWeight: fontWeight.bold,
  },

  todoTitle: {
    minWidth: 0,
    flexGrow: 1,
    color: colors.text,
    fontSize: "15px",
    lineHeight: "18px",
  },

  todoTitleDone: {
    color: colors.textMuted,
  },

  delete: {
    flexShrink: 0,
    cursor: "pointer",
    color: colors.textFaint,
    fontSize: "14px",
    lineHeight: "17px",
  },

  notFound: {
    marginInline: "auto",
    maxWidth: layout.wide,
    paddingInline: space.lg,
    paddingBlock: space.xxxl,
  },

  notFoundCard: {
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: space.lg,
  },

  notFoundBody: {
    marginTop: space.sm,
    color: colors.textMuted,
  },

  notFoundLink: {
    marginTop: space.lg,
    display: "inline-block",
    paddingBlock: space.sm,
  },
});

const navigationView = (model: LoggedIn, h: HtmlBuilder<Message>): Html => {
  return h.nav(
    [...sx(h, styles.nav)],
    [
      h.div(
        [...sx(h, styles.navBar)],
        [
          h.div(
            [...sx(h, styles.brand)],
            [h.a([h.Href(homeRouter())], [APP_NAME])],
          ),
          h.ul(
            [...sx(h, styles.navLinks)],
            [
              h.li(
                [],
                [
                  h.a(
                    [
                      h.Href(todosRouter()),
                      ...sx(
                        h,
                        styles.navLink,
                        model.route._tag === "Todos"
                          ? styles.navLinkActive
                          : styles.navLinkIdle,
                      ),
                    ],
                    ["Todos"],
                  ),
                ],
              ),
            ],
          ),
          h.div(
            [...sx(h, styles.navAccount)],
            [
              h.span([...sx(h, styles.navUser)], [model.session.name]),
              h.button(
                [
                  h.Type("button"),
                  h.OnClick(ClickedSignOut()),
                  ...sx(h, styles.mutedButton, styles.signOutButton),
                ],
                ["Sign out"],
              ),
            ],
          ),
        ],
      ),
    ],
  );
};

export const view = (model: Model, h: HtmlBuilder<Message>): Document =>
  model._tag === "LoggedOut" ? loggedOutView(model, h) : loggedInView(model, h);

const loggedOutView = (model: LoggedOut, h: HtmlBuilder<Message>): Document => {
  return M.value(model.route).pipe(
    M.withReturnType<Document>(),
    M.tagsExhaustive({
      Home: () => ({ title: APP_NAME, body: landingView(false, h) }),
      // Redirect in flight; render the landing rather than a flash of form.
      Todos: () => ({ title: APP_NAME, body: landingView(false, h) }),
      Login: () => ({
        title:
          model.loginPage.mode._tag === "SignInMode"
            ? `Sign in — ${APP_NAME}`
            : `Sign up — ${APP_NAME}`,
        body: loginView(model, h),
      }),
      NotFound: ({ path }) => ({
        title: "Not Found",
        body: h.div(
          [...sx(h, shared.screen)],
          [notFoundView("Page not found", `No route for ${path}.`, h)],
        ),
      }),
    }),
  );
};

const loginView = (model: LoggedOut, h: HtmlBuilder<Message>): Html => {
  return h.submodel({
    slotId: "login",
    model: model.loginPage,
    view: Login.view,
    toParentMessage: (message) => GotLoginMessage({ message }),
  });
};

const loggedInView = (model: LoggedIn, h: HtmlBuilder<Message>): Document => {
  // The todos route is a self-contained page (per its OpenPencil frame): no shared
  // nav shell. Home and the error/redirect routes keep the nav.
  if (model.route._tag === "Home") {
    return { title: APP_NAME, body: landingView(true, h) };
  }
  if (model.route._tag === "Todos") {
    return { title: `Todos — ${APP_NAME}`, body: todosView(model, h) };
  }

  const routeContent = M.value(model.route).pipe(
    M.tagsExhaustive({
      NotFound: ({ path }) =>
        notFoundView("Page not found", `No route for ${path}.`, h),
      Login: () => h.empty,
    }),
  );

  return {
    title:
      model.route._tag === "NotFound" ? "Not Found" : `Todos — ${APP_NAME}`,
    body: h.div(
      [...sx(h, shared.screen)],
      [navigationView(model, h), routeContent],
    ),
  };
};

const landingView = (isLoggedIn: boolean, h: HtmlBuilder<Message>): Html => {
  return h.main(
    [...sx(h, shared.screen, shared.centered)],
    [
      h.div(
        [...sx(h, styles.landing)],
        [
          h.h1([...sx(h, styles.landingHeading)], [APP_NAME]),
          h.p(
            [...sx(h, styles.landingBody)],
            [
              "A simple todo list built end-to-end with Effect, using Foldkit and Alchemy.",
            ],
          ),
          h.a(
            [
              h.Href(isLoggedIn ? todosRouter() : loginRouter()),
              ...sx(h, styles.landingLink),
            ],
            [isLoggedIn ? "Open your todos →" : "Sign in to your todos →"],
          ),
        ],
      ),
    ],
  );
};

// Inline icons. Stroke colors are the design-token hexes (the SVG stroke
// attribute can't reference a StyleX var); they stay 1:1 with tokens.stylex.
const checkIcon = (h: HtmlBuilder<Message>): Html =>
  h.span([...sx(h, styles.checkIcon)], ["✓"]);

// The wrapping <li> (sized to TODO_ROW_HEIGHT_PX, display: grid) is
// supplied by VirtualList itself; this returns just the row's content.
// `styles.todoRow`'s `alignSelf: "start"` keeps it flush at the top of
// that grid cell instead of the grid default (stretch/center).
const todoItemView = (todo: Todo, h: HtmlBuilder<Message>): Html => {
  const toggleLabel = todo.completed
    ? `Mark "${todo.title}" as not done`
    : `Mark "${todo.title}" as done`;

  return h.div(
    [...sx(h, styles.todoRow)],
    [
      h.button(
        [
          h.Type("button"),
          h.Role("checkbox"),
          h.AriaChecked(todo.completed),
          h.OnClick(ClickedToggle({ id: todo.id, completed: !todo.completed })),
          h.AriaLabel(toggleLabel),
          ...sx(
            h,
            styles.todoCheckbox,
            todo.completed && styles.todoCheckboxDone,
          ),
        ],
        todo.completed ? [checkIcon(h)] : [],
      ),
      h.span(
        [...sx(h, styles.todoTitle, todo.completed && styles.todoTitleDone)],
        [todo.title],
      ),
      h.span(
        [
          h.Role("button"),
          h.AriaLabel(`Delete "${todo.title}"`),
          h.OnClick(ClickedDelete({ id: todo.id })),
          ...sx(h, styles.delete),
        ],
        ["×"],
      ),
    ],
  );
};

// The optimistic row for a create the server hasn't confirmed yet. It lives
// outside the VirtualList because it has no id to key on, and it's inert —
// there is nothing to toggle or delete until the row actually exists.
const pendingTodoView = (title: string, h: HtmlBuilder<Message>): Html =>
  h.div(
    [...sx(h, styles.todoRow, styles.todoRowPending)],
    [
      h.span([...sx(h, styles.todoCheckbox)], []),
      h.span([...sx(h, styles.todoTitle)], [title]),
    ],
  );

const todoListView = (model: LoggedIn, h: HtmlBuilder<Message>): Html => {
  return M.value(model.todos).pipe(
    M.withReturnType<Html>(),
    M.tagsExhaustive({
      TodosLoading: () => h.div([...sx(h, styles.status)], ["Loading…"]),
      TodosFailed: ({ error }) =>
        h.div([...sx(h, styles.listError), h.Role("alert")], [error]),
      TodosLoaded: ({ todos }) => {
        // In-flight deletes are excluded from rows, empty state and count.
        const visible = Array.filter(
          todos,
          (todo) => !model.deleting.includes(todo.id),
        );
        const list = (): Html =>
          h.submodel({
            slotId: "todo-list",
            model: model.todoList,
            view: VirtualList.view<Todo>(),
            viewInputs: {
              items: visible,
              itemToKey: (todo) => todo.id,
              itemToView: (todo) => todoItemView(todo, h),
              containerClassName: stylex.props(styles.todoListContainer)
                .className,
            },
            toParentMessage: (message) => GotVirtualListMessage({ message }),
          });

        if (visible.length === 0) {
          // A pending create is never "nothing to do" — the optimistic row
          // renders as this element's sibling, so the empty state stands down
          // rather than contradicting it.
          return Option.isSome(model.pending)
            ? h.empty
            : h.div([...sx(h, styles.status)], ["Nothing to do yet."]);
        }
        return list();
      },
    }),
  );
};

const todoCount = (model: LoggedIn): { done: number; total: number } =>
  model.todos._tag === "TodosLoaded"
    ? {
        done: Array.filter(model.todos.todos, (t) => t.completed).length,
        total: model.todos.todos.length,
      }
    : { done: 0, total: 0 };

const todosView = (model: LoggedIn, h: HtmlBuilder<Message>): Html => {
  const { done, total } = todoCount(model);

  return h.main(
    [...sx(h, styles.todosPage)],
    [
      h.div(
        [...sx(h, styles.todosColumn)],
        [
          h.div(
            [...sx(h, styles.todosHeader)],
            [
              h.div([...sx(h, styles.wordmark)], [APP_NAME]),
              h.div(
                [...sx(h, styles.headerRight)],
                [
                  h.div([...sx(h, styles.count)], [`${done} of ${total} done`]),
                  h.button(
                    [
                      h.Type("button"),
                      h.OnClick(ClickedSignOut()),
                      ...sx(h, styles.signOut),
                    ],
                    ["Sign out"],
                  ),
                ],
              ),
            ],
          ),
          h.form(
            [...sx(h, styles.compose), h.OnSubmit(SubmittedNewTodo())],
            [
              h.div(
                [...sx(h, styles.composeField)],
                [
                  h.span([...sx(h, styles.composePlus)], ["+"]),
                  h.label(
                    [
                      h.Attribute("htmlFor", "new-todo"),
                      ...sx(h, shared.srOnly),
                    ],
                    ["New todo"],
                  ),
                  h.input([
                    h.Id("new-todo"),
                    h.Type("text"),
                    h.Placeholder("What needs doing?"),
                    h.Value(model.newTitle),
                    h.OnInput((value) => UpdatedNewTitle({ value })),
                    ...sx(h, styles.composeInput),
                  ]),
                ],
              ),
              Option.isSome(model.pending)
                ? h.span([...sx(h, styles.composeSaving)], ["Saving…"])
                : h.empty,
            ],
          ),
          Option.match(model.actionError, {
            onNone: () => h.empty,
            onSome: (error) =>
              h.p([...sx(h, styles.actionError), h.Role("alert")], [error]),
          }),
          todoListView(model, h),
          // Sibling of the list rather than a wrapper around it: introducing
          // a container only while a create is in flight changes the element
          // at the list's position, which makes the differ tear down and
          // rebuild the whole VirtualList. As a sibling that alternates with
          // h.empty, the list's own subtree is untouched.
          Option.match(model.pending, {
            onNone: () => h.empty,
            onSome: (title) => pendingTodoView(title, h),
          }),
        ],
      ),
    ],
  );
};

const notFoundView = (
  heading: string,
  detail: string,
  h: HtmlBuilder<Message>,
): Html => {
  return h.section(
    [...sx(h, styles.notFound)],
    [
      h.div(
        [...sx(h, styles.notFoundCard)],
        [
          h.h1([...sx(h, shared.heading)], [heading]),
          h.p([...sx(h, styles.notFoundBody)], [detail]),
          h.a(
            [
              h.Href(homeRouter()),
              ...sx(h, shared.button, styles.notFoundLink),
            ],
            ["Back home"],
          ),
        ],
      ),
    ],
  );
};

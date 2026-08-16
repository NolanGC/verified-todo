import { MAX_TODO_TITLE_LENGTH, Todo, TodoId } from "@foldkit/backend";
import * as stylex from "@stylexjs/stylex";
import { Array, Effect, Match as M, Option, Schema as S } from "effect";
import { Command, Runtime } from "foldkit";
import { type Document, type Html, type HtmlBuilder } from "foldkit/html";
import { m } from "foldkit/message";
import { UrlRequest, load, pushUrl, replaceUrl } from "foldkit/navigation";
import { ts } from "foldkit/schema";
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
  letterSpacing,
  lineHeight,
  radius,
  space,
} from "./tokens.stylex";

const APP_NAME = "verified-todo";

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
  // True while a create request is in flight; the form is disabled so a
  // double submit can't insert twice.
  creating: S.Boolean,
  // Ids whose delete is in flight; hidden by the list view. The todo stays
  // in `todos`, so a failure restores the row in place.
  deleting: S.Array(TodoId),
  // Latest failed mutation (create/toggle/delete); cleared on the next edit.
  actionError: S.Option(S.String),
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
export const FailedMutateTodo = m("FailedMutateTodo", { error: S.String });
// Delete carries the id so the optimistically hidden row can be restored.
export const FailedDeleteTodo = m("FailedDeleteTodo", {
  id: TodoId,
  error: S.String,
});
export const GotLoginMessage = m("GotLoginMessage", {
  message: Login.Message,
});
export const ClickedSignOut = m("ClickedSignOut");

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
  FailedMutateTodo,
  FailedDeleteTodo,
  GotLoginMessage,
  ClickedSignOut,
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
    creating: false,
    deleting: [],
    actionError: Option.none(),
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
  execute: ({ url }) => pushUrl(url).pipe(Effect.as(CompletedNavigateInternal())),
});

const LoadExternal = Command.define("LoadExternal", {
  args: { href: S.String },
  messages: [CompletedLoadExternal],
  execute: ({ href }) => load(href).pipe(Effect.as(CompletedLoadExternal())),
});

const RedirectToLogin = Command.define("RedirectToLogin", {
  messages: [CompletedNavigateInternal],
  execute: replaceUrl(loginRouter()).pipe(Effect.as(CompletedNavigateInternal())),
});

const RedirectToTodos = Command.define("RedirectToTodos", {
  messages: [CompletedNavigateInternal],
  execute: replaceUrl(todosRouter()).pipe(Effect.as(CompletedNavigateInternal())),
});

const RedirectToHome = Command.define("RedirectToHome", {
  messages: [CompletedNavigateInternal],
  execute: replaceUrl(homeRouter()).pipe(Effect.as(CompletedNavigateInternal())),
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
  execute:
    apiFetch("/api/todos").pipe(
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
  messages: [CreatedTodo, FailedMutateTodo],
  execute: ({ title }) =>
    apiFetch("/api/todos", jsonInit("POST", { title })).pipe(
    Effect.map(({ response, text }) =>
      Option.match(response.ok ? decodeTodo(parseJson(text)) : Option.none(), {
        onNone: () =>
          FailedMutateTodo({
            error: errorMessage(response, text, "Failed to add the todo."),
          }),
        onSome: (todo) => CreatedTodo({ todo }),
      }),
    ),
    Effect.catch((error) =>
      Effect.succeed(FailedMutateTodo({ error: String(error) })),
    ),
  ),
});

export const ToggleTodo = Command.define("ToggleTodo", {
  args: { id: TodoId, completed: S.Boolean },
  messages: [UpdatedTodo, FailedMutateTodo],
  execute: ({ completed, id }) =>
    apiFetch(`/api/todos/${id}`, jsonInit("PATCH", { completed })).pipe(
    Effect.map(({ response, text }) =>
      Option.match(response.ok ? decodeTodo(parseJson(text)) : Option.none(), {
        onNone: () =>
          FailedMutateTodo({
            error: errorMessage(response, text, "Failed to update the todo."),
          }),
        onSome: (todo) => UpdatedTodo({ todo }),
      }),
    ),
    Effect.catch((error) =>
      Effect.succeed(FailedMutateTodo({ error: String(error) })),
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

type UpdateReturn = readonly [Model, ReadonlyArray<Command.Command<Message, never, never>>];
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

      SubmittedNewTodo: () => {
        if (model._tag !== "LoggedIn" || model.creating) return [model, []];
        const title = model.newTitle.trim();
        if (title.length === 0) return [model, []];
        return [
          evo(model, {
            creating: () => true,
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
                newTitle: () => "",
                creating: () => false,
              }),
              [],
            ]
          : [model, []],

      ClickedToggle: ({ completed, id }) =>
        model._tag === "LoggedIn"
          ? [model, [ToggleTodo({ id, completed })]]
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

      FailedMutateTodo: ({ error }) =>
        model._tag === "LoggedIn"
          ? [
              evo(model, {
                creating: () => false,
                actionError: () => Option.some(error),
              }),
              [],
            ]
          : [model, []],
    }),
  );

// SUBSCRIPTIONS

// This app has no sockets or other live resources; exported (as nothing) so
// entry.ts and scripts/prerender.ts can drive every app the same way.
export const subscriptions = undefined;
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

  // === Todos page (mirrors design/spec/todos_in_loaded_many@1440.jsx) ===

  todosPage: {
    minHeight: "100vh",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    backgroundColor: colors.page,
    color: colors.text,
    paddingTop: space.huge, // 96px
    paddingBottom: "64px",
    paddingInline: space.xl, // 24px
    fontSynthesis: "none",
    WebkitFontSmoothing: "antialiased",
    MozOsxFontSmoothing: "grayscale",
  },

  todosColumn: {
    width: "600px",
    display: "flex",
    flexDirection: "column",
    gap: space.xxxl, // 40px
  },

  todosHeader: {
    display: "flex",
    alignItems: "flex-start",
    justifyContent: "space-between",
    width: "100%",
  },

  todosHeaderLeft: {
    display: "flex",
    flexDirection: "column",
    gap: "10px",
  },

  wordmark: {
    color: colors.text,
    fontFamily: '"Instrument Serif", serif',
    fontSize: fontSize.xl4, // 40px
    letterSpacing: letterSpacing.tight, // -0.02em
    lineHeight: lineHeight.xl4, // 44px
  },

  countRow: {
    display: "flex",
    alignItems: "center",
    gap: "5px",
  },

  countDone: {
    color: colors.accent,
    fontSize: fontSize.xs, // 12px
    fontWeight: fontWeight.medium,
    letterSpacing: letterSpacing.wide, // 0.08em
    lineHeight: "16px",
  },

  countTotal: {
    color: colors.textFaint,
    fontSize: fontSize.xs,
    letterSpacing: letterSpacing.wide,
    lineHeight: "16px",
  },

  signOutWrap: {
    paddingTop: "12px",
  },

  signOut: {
    padding: 0,
    backgroundColor: "transparent",
    borderWidth: 0,
    color: colors.textMuted,
    fontSize: fontSize.sm,
    lineHeight: lineHeight.sm,
    appearance: "none",
    cursor: "pointer",
  },

  composeBar: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
    backgroundColor: colors.surface,
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: colors.borderControl,
    borderRadius: radius.lg, // 14px
    paddingBlock: "14px",
    paddingLeft: "16px",
    paddingRight: "14px",
    width: "100%",
  },

  composeIcon: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    width: "22px",
    height: "22px",
  },

  composeInput: {
    minWidth: 0,
    flexGrow: 1,
    borderWidth: 0,
    backgroundColor: "transparent",
    color: colors.text,
    fontSize: fontSize.base,
    lineHeight: lineHeight.base,
    padding: 0,
    outlineStyle: "none",
    "::placeholder": { color: colors.textFaint },
  },

  composeAdd: {
    flexShrink: 0,
    borderWidth: 0,
    backgroundColor: colors.accent,
    borderRadius: radius.sm, // 6px
    paddingBlock: "8px",
    paddingInline: "16px",
    color: colors.page,
    fontSize: fontSize.sm,
    fontWeight: fontWeight.semibold,
    lineHeight: lineHeight.sm,
    appearance: "none",
    cursor: "pointer",
  },

  actionError: {
    marginTop: space.md,
  },

  status: {
    marginTop: space.xxl,
    color: colors.textFaint,
  },

  todoList: {
    display: "flex",
    flexDirection: "column",
    width: "100%",
  },

  todoRow: {
    display: "flex",
    alignItems: "center",
    gap: "14px",
    paddingBlock: "15px",
    paddingLeft: "16px",
    paddingRight: "14px",
    width: "100%",
  },

  todoRowDivider: {
    borderBottomWidth: "1px",
    borderBottomStyle: "solid",
    borderBottomColor: colors.divider,
  },

  todoCheckbox: {
    width: "22px",
    height: "22px",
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
    borderColor: colors.accent,
    backgroundColor: colors.accent,
  },

  todoTitle: {
    minWidth: 0,
    flexGrow: 1,
    color: colors.text,
    fontSize: fontSize.base,
    lineHeight: lineHeight.base,
  },

  todoTitleDone: {
    color: colors.textFaint,
    textDecorationLine: "line-through",
    textDecorationThickness: "1px",
    textUnderlinePosition: "from-font",
  },

  delete: {
    flexShrink: 0,
    cursor: "pointer",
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
  // The todos route is a self-contained page (per its Paper frame): no shared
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
    title: model.route._tag === "NotFound" ? "Not Found" : `Todos — ${APP_NAME}`,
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
const plusIcon = (h: HtmlBuilder<Message>): Html => {
  return h.svg(
    [
      h.Attribute("width", "18"),
      h.Attribute("height", "18"),
      h.Attribute("viewBox", "0 0 18 18"),
    ],
    [
      h.path(
        [
          h.Attribute("d", "M9 3.75V14.25M3.75 9H14.25"),
          h.Attribute("fill", "none"),
          h.Attribute("stroke", colors.textFaint),
          h.Attribute("stroke-width", "1.5"),
          h.Attribute("stroke-linecap", "round"),
        ],
        [],
      ),
    ],
  );
};

const checkIcon = (h: HtmlBuilder<Message>): Html => {
  return h.svg(
    [
      h.Attribute("width", "12"),
      h.Attribute("height", "12"),
      h.Attribute("viewBox", "0 0 12 12"),
    ],
    [
      h.path(
        [
          h.Attribute("d", "M2.5 6.25L4.9 8.5L9.5 3.75"),
          h.Attribute("fill", "none"),
          h.Attribute("stroke", colors.page),
          h.Attribute("stroke-width", "1.8"),
          h.Attribute("stroke-linecap", "round"),
          h.Attribute("stroke-linejoin", "round"),
        ],
        [],
      ),
    ],
  );
};

const todoItemView = (todo: Todo, hasDivider: boolean, h: HtmlBuilder<Message>): Html => {
  const toggleLabel = todo.completed
    ? `Mark "${todo.title}" as not done`
    : `Mark "${todo.title}" as done`;

  return h.keyed("li")(
    todo.id,
    [...sx(h, styles.todoRow, hasDivider && styles.todoRowDivider)],
    [
      h.button(
        [
          h.Type("button"),
          h.Role("checkbox"),
          h.AriaChecked(todo.completed),
          h.OnClick(ClickedToggle({ id: todo.id, completed: !todo.completed })),
          h.AriaLabel(toggleLabel),
          ...sx(h, styles.todoCheckbox, todo.completed && styles.todoCheckboxDone),
        ],
        todo.completed ? [checkIcon(h)] : [],
      ),
      h.span(
        [...sx(h, styles.todoTitle, todo.completed && styles.todoTitleDone)],
        [todo.title],
      ),
      h.svg(
        [
          h.Attribute("width", "18"),
          h.Attribute("height", "18"),
          h.Attribute("viewBox", "0 0 18 18"),
          h.Role("button"),
          h.AriaLabel(`Delete "${todo.title}"`),
          h.OnClick(ClickedDelete({ id: todo.id })),
          ...sx(h, styles.delete),
        ],
        [
          h.path(
            [
              h.Attribute("d", "M4.5 4.5L13.5 13.5M13.5 4.5L4.5 13.5"),
              h.Attribute("fill", "none"),
              h.Attribute("stroke", colors.textFaint),
              h.Attribute("stroke-width", "1.5"),
              h.Attribute("stroke-linecap", "round"),
            ],
            [],
          ),
        ],
      ),
    ],
  );
};

const todoListView = (model: LoggedIn, h: HtmlBuilder<Message>): Html => {
  return M.value(model.todos).pipe(
    M.withReturnType<Html>(),
    M.tagsExhaustive({
      TodosLoading: () => h.p([...sx(h, styles.status)], ["Loading todos…"]),
      TodosFailed: ({ error }) =>
        h.p(
          [...sx(h, styles.todoList, shared.errorText), h.Role("alert")],
          [error],
        ),
      TodosLoaded: ({ todos }) => {
        // In-flight deletes are excluded from rows, empty state and count.
        const visible = Array.filter(
          todos,
          (todo) => !model.deleting.includes(todo.id),
        );
        if (visible.length === 0) {
          return h.p([...sx(h, styles.status)], ["Nothing to do yet."]);
        }
        // The design draws a divider under every row except the last.
        return h.ul(
          [...sx(h, styles.todoList)],
          visible.map((todo, i) => todoItemView(todo, i < visible.length - 1, h)),
        );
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

const todosView = (model: LoggedIn, h: HtmlBuilder<Message>): Html => {  const canSubmit =
    !model.creating &&
    model.newTitle.trim().length > 0 &&
    model.newTitle.trim().length <= MAX_TODO_TITLE_LENGTH;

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
              h.div(
                [...sx(h, styles.todosHeaderLeft)],
                [
                  h.div([...sx(h, styles.wordmark)], [APP_NAME]),
                  h.div(
                    [...sx(h, styles.countRow)],
                    [
                      h.div([...sx(h, styles.countDone)], [`${done} DONE`]),
                      h.div([...sx(h, styles.countTotal)], [`/ ${total} TOTAL`]),
                    ],
                  ),
                ],
              ),
              h.div(
                [...sx(h, styles.signOutWrap)],
                [
                  h.div(
                    [
                      h.Role("button"),
                      h.OnClick(ClickedSignOut()),
                      h.Attribute("tabindex", "0"),
                      ...sx(h, styles.signOut),
                    ],
                    ["Sign out"],
                  ),
                ],
              ),
            ],
          ),
          h.form(
            [...sx(h, styles.composeBar), h.OnSubmit(SubmittedNewTodo())],
            [
              h.div([...sx(h, styles.composeIcon)], [plusIcon(h)]),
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
                h.Disabled(model.creating),
                ...sx(h, styles.composeInput),
              ]),
              h.button(
                [
                  h.Type("submit"),
                  h.Disabled(!canSubmit),
                  ...sx(h, styles.composeAdd),
                ],
                [model.creating ? "Adding…" : "Add"],
              ),
            ],
          ),
          Option.match(model.actionError, {
            onNone: () => h.empty,
            onSome: (error) =>
              h.p(
                [...sx(h, styles.actionError, shared.errorText), h.Role("alert")],
                [error],
              ),
          }),
          todoListView(model, h),
        ],
      ),
    ],
  );
};

const notFoundView = (heading: string, detail: string, h: HtmlBuilder<Message>): Html => {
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

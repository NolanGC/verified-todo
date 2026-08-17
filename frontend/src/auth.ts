import { UserId } from "@foldkit/backend";
import { Effect, Option, Schema as S } from "effect";
import { Command } from "foldkit";
import { m } from "foldkit/message";

import { API_URL } from "./config";

// A cached copy of the profile; the http-only cookie is the authority.
export const Session = S.Struct({
  userId: UserId,
  email: S.String,
  name: S.String,
});
export type Session = typeof Session.Type;

const SESSION_STORAGE_KEY = "foldkit-session";

// MESSAGE

export const GotSession = m("GotSession", {
  maybeSession: S.Option(Session),
});
export const FailedCheckSession = m("FailedCheckSession", { error: S.String });
export const SucceededAuth = m("SucceededAuth", { session: Session });
export const FailedAuth = m("FailedAuth", { error: S.String });
export const CompletedSignOut = m("CompletedSignOut");
export const CompletedSessionPersistence = m("CompletedSessionPersistence");

// API

const UserPayload = S.Struct({
  user: S.Struct({ id: UserId, email: S.String, name: S.String }),
});
const decodeUserPayload = S.decodeUnknownOption(UserPayload);

const toSession = (payload: typeof UserPayload.Type): Session => ({
  userId: payload.user.id,
  email: payload.user.email,
  name: payload.user.name,
});

// Cookie-authenticated across an origin split, so every call is credentialed.
const authFetch = (path: string, init?: RequestInit) =>
  Effect.tryPromise(async () => {
    const response = await fetch(new URL(path, API_URL), {
      credentials: "include",
      ...init,
    });
    const body: unknown = await response.json().catch(() => null);
    return { response, body };
  });

const decodeErrorPayload = S.decodeUnknownOption(
  S.Struct({ message: S.String }),
);

const errorMessage = (body: unknown, fallback: string): string =>
  Option.match(decodeErrorPayload(body), {
    onNone: () => fallback,
    onSome: ({ message }) => message,
  });

const postJson = (payload: unknown): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(payload),
});

// COMMAND

// Asks the server who the cookie belongs to. This is the boot-time
// authority; the localStorage copy only provides instant first paint.
export const CheckSession = Command.define("CheckSession", {
  messages: [GotSession, FailedCheckSession],
  execute: authFetch("/api/auth/get-session").pipe(
    Effect.map(({ body }) =>
      GotSession({
        maybeSession: Option.map(decodeUserPayload(body), toSession),
      }),
    ),
    Effect.catch((error) =>
      Effect.succeed(FailedCheckSession({ error: String(error) })),
    ),
  ),
});

export const SignIn = Command.define("SignIn", {
  args: { email: S.String, password: S.String },
  messages: [SucceededAuth, FailedAuth],
  execute: ({ email, password }) =>
    authFetch("/api/auth/sign-in/email", postJson({ email, password })).pipe(
      Effect.map(({ response, body }) =>
        Option.match(response.ok ? decodeUserPayload(body) : Option.none(), {
          onNone: () =>
            FailedAuth({
              error: errorMessage(body, "Sign in failed."),
            }),
          onSome: (payload) => SucceededAuth({ session: toSession(payload) }),
        }),
      ),
      Effect.catch((error) =>
        Effect.succeed(FailedAuth({ error: String(error) })),
      ),
    ),
});

export const SignUp = Command.define("SignUp", {
  args: { name: S.String, email: S.String, password: S.String },
  messages: [SucceededAuth, FailedAuth],
  execute: ({ name, email, password }) =>
    authFetch(
      "/api/auth/sign-up/email",
      postJson({ name, email, password }),
    ).pipe(
      Effect.map(({ response, body }) =>
        Option.match(response.ok ? decodeUserPayload(body) : Option.none(), {
          onNone: () =>
            FailedAuth({
              error: errorMessage(body, "Sign up failed."),
            }),
          onSome: (payload) => SucceededAuth({ session: toSession(payload) }),
        }),
      ),
      Effect.catch((error) =>
        Effect.succeed(FailedAuth({ error: String(error) })),
      ),
    ),
});

// Sign-out is best-effort: the client drops its state either way, and the
// server-side session expires on its own if the request never lands.
export const SignOut = Command.define("SignOut", {
  messages: [CompletedSignOut],
  execute: authFetch("/api/auth/sign-out", postJson({})).pipe(
    Effect.ignore,
    Effect.as(CompletedSignOut()),
  ),
});

// SESSION CACHE (localStorage)

const encodeSession = S.encodeSync(S.fromJsonString(Session));
const decodeStoredSession = S.decodeUnknownOption(S.fromJsonString(Session));

export const readStoredSession = Effect.sync(
  (): Option.Option<Session> =>
    Option.flatMap(
      Option.fromNullishOr(localStorage.getItem(SESSION_STORAGE_KEY)),
      decodeStoredSession,
    ),
).pipe(Effect.catch(() => Effect.succeedNone));

export const SaveSession = Command.define("SaveSession", {
  args: { session: Session },
  messages: [CompletedSessionPersistence],
  execute: ({ session }) =>
    Effect.sync(() =>
      localStorage.setItem(SESSION_STORAGE_KEY, encodeSession(session)),
    ).pipe(Effect.ignore, Effect.as(CompletedSessionPersistence())),
});

export const ClearSession = Command.define("ClearSession", {
  messages: [CompletedSessionPersistence],
  execute: Effect.sync(() => localStorage.removeItem(SESSION_STORAGE_KEY)).pipe(
    Effect.ignore,
    Effect.as(CompletedSessionPersistence()),
  ),
});

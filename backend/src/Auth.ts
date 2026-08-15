import type { RuntimeContext } from "alchemy";
import * as Alchemy from "alchemy";
import * as Cloudflare from "alchemy/Cloudflare";
import * as Output from "alchemy/Output";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { drizzle } from "drizzle-orm/node-postgres";
import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as HttpMiddleware from "effect/unstable/http/HttpMiddleware";
import * as HttpServerRequest from "effect/unstable/http/HttpServerRequest";
import * as HttpServerResponse from "effect/unstable/http/HttpServerResponse";
import pg from "pg";

import { Account, Session, User, Verification } from "./auth-schema.ts";
import { UserId } from "./TodoProtocol.ts";
import { Hyperdrive } from "./Db.ts";

export class AuthError extends Data.TaggedError("AuthError")<{
  cause: unknown;
}> {}

export type AuthUser = {
  readonly id: UserId;
  readonly name: string;
  readonly email: string;
};

type MakeAuthOptions = {
  secret: string;
  baseOrigin: string;
  frontendOrigin: Option.Option<string>;
  isLocal: boolean;
};

// Only FRONTEND_ORIGIN may make credentialed requests. A wildcard would let
// any site ride the SameSite=None session cookie; Option.none (missing
// binding) denies everything. The Tauri origins are the one exception —
// browsers can't fake them and each app has its own cookie jar.
const DESKTOP_ORIGINS: ReadonlySet<string> = new Set([
  "tauri://localhost",
  "http://tauri.localhost",
]);

const makeIsAllowedOrigin =
  (frontendOrigin: Option.Option<string>) =>
  (origin: string): boolean =>
    DESKTOP_ORIGINS.has(origin) ||
    Option.exists(frontendOrigin, (allowed) => allowed === origin);

const makeAuth = (pool: pg.Pool, options: MakeAuthOptions) => {
  const isAllowedOrigin = makeIsAllowedOrigin(options.frontendOrigin);
  return betterAuth({
    database: drizzleAdapter(drizzle({ client: pool }), {
      provider: "pg",
      schema: {
        user: User,
        session: Session,
        account: Account,
        verification: Verification,
      },
    }),
    secret: options.secret,
    baseURL: options.baseOrigin,
    basePath: "/api/auth",
    emailAndPassword: {
      enabled: true,
      // We can add something here for email verification (Cloudflare Email Routing
      // domain + `Cloudflare.Email.Send`); wire `sendVerificationEmail` in
      // `emailVerification` at the same time.
      requireEmailVerification: false,
    },
    session: {
      // Short-lived signed cookie holding the session payload, so gated
      // requests validate without a database round-trip until it expires.
      cookieCache: {
        enabled: true,
        maxAge: 5 * 60,
      },
    },
    // BetterAuth checks the Origin header of state-changing requests
    // against this list; echoing the (validated) request origin keeps it in
    // lockstep with the CORS policy in ChatService.
    trustedOrigins: (request) => {
      const origin = request?.headers.get("origin");
      return origin != null && isAllowedOrigin(origin) ? [origin] : [];
    },
    // Prod is cross-site, so the cookie needs `SameSite=None; Secure`. Dev is
    // same-site localhost, where Safari refuses `Secure` over http.
    advanced: options.isLocal
      ? {}
      : {
          defaultCookieAttributes: {
            sameSite: "none",
            secure: true,
          },
        },
    // OAuth extension point — add providers here later, e.g.
    // just a config change so should be easy
    // socialProviders: { github: { clientId, clientSecret } }.
  });
};

type AuthInstance = ReturnType<typeof makeAuth>;

export type BetterAuthApi = {
  /** Reads the worker env, so call only inside a request handler. */
  isAllowedOrigin: (origin: string) => boolean;
  withAuth: <A>(
    requestUrl: string,
    use: (auth: AuthInstance) => Promise<A>,
  ) => Effect.Effect<A, AuthError, RuntimeContext>;
  /** Resolve the session cookie on `request` to its user, if any. */
  sessionUser: (
    request: Request,
  ) => Effect.Effect<Option.Option<AuthUser>, AuthError, RuntimeContext>;
};

/**
 * Effect-native BetterAuth for workers. `withAuth` opens a fresh pool per
 * invocation, since pg sockets can't cross Worker invocations; Hyperdrive
 * does the real pooling server-side.
 */
export class BetterAuth extends Context.Service<BetterAuth, BetterAuthApi>()(
  "BetterAuth",
) {}

/** Route-gating helpers; build once per worker from `BetterAuth`. */
export const makeAuthGate = (auth: BetterAuthApi) => {
  // BetterAuth's cookie cache answers most lookups without hitting the db.
  const sessionUser: Effect.Effect<
    Option.Option<AuthUser>,
    AuthError,
    RuntimeContext | HttpServerRequest.HttpServerRequest
  > = Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    return yield* auth.sessionUser(request.source as Request);
  });

  const unauthorized = HttpServerResponse.text("Unauthorized", {
    status: 401,
  });

  // The auth backend failing is a server-side outage, not a client
  // problem: log it and degrade to a 503 instead of crashing the handler.
  const authUnavailable = (error: AuthError) =>
    Effect.logError("Auth backend unavailable", error.cause).pipe(
      Effect.as(
        HttpServerResponse.text("Service unavailable", { status: 503 }),
      ),
    );

  // Credentialed CORS: a wildcard is invalid, the origin must be echoed back.
  const cors = HttpMiddleware.cors({
    allowedOrigins: auth.isAllowedOrigin,
    credentials: true,
  });

  // BetterAuth owns everything under /api/auth/*; mount this there.
  const handleAuthApi = Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const source = request.source as Request;
    const response = yield* auth.withAuth(source.url, (instance) =>
      instance.handler(source),
    );
    return HttpServerResponse.fromWeb(response);
  }).pipe(Effect.catchTag("AuthError", authUnavailable));

  return { sessionUser, unauthorized, authUnavailable, cors, handleAuthApi };
};

export const BetterAuthPg = Layer.effect(
  BetterAuth,
  Effect.gen(function* () {
    const conn = yield* Cloudflare.Hyperdrive.Connect(Hyperdrive);
    const env = yield* Cloudflare.Workers.WorkerEnvironment;
    const secretResource = yield* Alchemy.Random("BetterAuthSecret");
    // Registers a `secret_text` binding at deploy time and reads it back
    // from the worker environment at runtime.
    const secret = yield* Output.named(
      Output.asOutput(secretResource.text),
      "BETTER_AUTH_SECRET",
    );

    // Bound in alchemy.run.ts and read lazily: it exists only at runtime, and
    // this layer also builds at plan time.
    const frontendOrigin = (): Option.Option<string> => {
      const raw = env.FRONTEND_ORIGIN as string | undefined;
      return raw ? Option.some(new URL(raw).origin) : Option.none();
    };

    const withAuth = <A>(
      requestUrl: string,
      use: (auth: AuthInstance) => Promise<A>,
    ) =>
      Effect.gen(function* () {
        const baseOrigin = new URL(requestUrl).origin;
        const connectionString = Redacted.value(yield* conn.connectionString);
        const secretValue = Redacted.value(yield* secret);
        const frontend = frontendOrigin();
        const pool = new pg.Pool({ connectionString, max: 1 });
        return yield* Effect.tryPromise({
          try: () =>
            use(
              makeAuth(pool, {
                secret: secretValue,
                baseOrigin,
                frontendOrigin: frontend,
                isLocal: /^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(
                  baseOrigin,
                ),
              }),
            ),
          catch: (cause) => new AuthError({ cause }),
        }).pipe(
          Effect.ensuring(Effect.promise(() => pool.end()).pipe(Effect.ignore)),
        );
      });

    return {
      isAllowedOrigin: (origin: string) =>
        makeIsAllowedOrigin(frontendOrigin())(origin),
      withAuth,
      sessionUser: (request: Request) =>
        withAuth(request.url, (auth) =>
          auth.api.getSession({ headers: request.headers }),
        ).pipe(
          Effect.map((result) =>
            Option.map(
              Option.fromNullishOr(result),
              // BetterAuth just verified the session cookie, so this is the
              // authoritative place to mint the branded id.
              ({ user }): AuthUser => ({
                id: UserId.make(user.id),
                name: user.name,
                email: user.email,
              }),
            ),
          ),
        ),
    };
  }),
);

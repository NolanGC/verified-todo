// Integration test against REAL infrastructure: deploys the full stack before
// the tests and destroys it after. Covers auth gating, sign-up, todo CRUD and
// per-user isolation. Does not cover sign-in/out, the frontend, or dev mode.
import * as Alchemy from "alchemy";
import * as Cloudflare from "alchemy/Cloudflare";
import * as Drizzle from "alchemy/Drizzle";
import * as Neon from "alchemy/Neon";
import * as Test from "alchemy/Test/Bun";
import { expect } from "bun:test";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schedule from "effect/Schedule";
import Stack from "../alchemy.run.ts";

// Opt-in guard: a bare `bun test` must never deploy real infrastructure.
// `bun run test:integ` sets INTEG=1.
if (process.env.INTEG !== "1") {
  console.log(
    "Skipping integration tests — run `bun run test:integ` (deploys real infrastructure).",
  );
  process.exit(0);
}

const { test, beforeAll, afterAll, deploy, destroy } = Test.make({
  providers: Layer.mergeAll(
    Cloudflare.providers(),
    Drizzle.providers(),
    Neon.providers(),
  ),
  // Local state on disk: each run deploys and destroys its own stack.
  state: Alchemy.localState(),
  // Names are deterministic per stage, so adopt whatever a failed past run
  // stranded rather than colliding with it.
  adopt: true,
});

const stack = beforeAll(deploy(Stack));

// Teardown must not leave paid resources behind, so retry transient failures.
afterAll(
  destroy(Stack).pipe(
    Effect.retry({ times: 3, schedule: Schedule.spaced("10 seconds") }),
  ),
);

const { getWhenReady } = Test;

interface ApiResponse {
  readonly status: number;
  readonly body: unknown;
  readonly setCookie: ReadonlyArray<string>;
}

// A fresh Hyperdrive config takes a while to propagate, until which DB-backed
// routes 5xx. Only 5xx is retried; 4xx and assertion failures are real bugs.
const isWarmupFailure = (error: unknown): boolean =>
  /failed \(5\d\d\)/.test(
    String(
      (error as { cause?: unknown }).cause ?? (error as { message?: unknown }),
    ),
  );

const retryWhileWarmingUp = <A, E>(effect: Effect.Effect<A, E>) =>
  effect.pipe(
    Effect.retry({
      while: isWarmupFailure,
      times: 24,
      schedule: Schedule.spaced("5 seconds"),
    }),
  );

// Error bodies are plain text ("Todo not found"), success bodies JSON.
const parseBody = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

const api = (
  apiUrl: string,
  path: string,
  options: {
    readonly method?: string;
    readonly cookie?: string;
    readonly body?: unknown;
  } = {},
) =>
  retryWhileWarmingUp(
    Effect.tryPromise(async (): Promise<ApiResponse> => {
      const method = options.method ?? "GET";
      const response = await fetch(new URL(path, apiUrl), {
        method,
        headers: {
          ...(options.body !== undefined && {
            "content-type": "application/json",
          }),
          ...(options.cookie !== undefined && { cookie: options.cookie }),
        },
        ...(options.body !== undefined && {
          body: JSON.stringify(options.body),
        }),
      });
      const text = await response.text();
      if (response.status >= 500) {
        throw new Error(
          `${method} ${path} failed (${response.status}): ${text}`,
        );
      }
      return {
        status: response.status,
        body: text === "" ? undefined : parseBody(text),
        setCookie: response.headers.getSetCookie(),
      };
    }),
  );

// Creates a real user and returns the session cookie, as a browser would.
const signUpTestUser = (apiUrl: string) =>
  Effect.gen(function* () {
    const response = yield* api(apiUrl, "/api/auth/sign-up/email", {
      method: "POST",
      body: {
        name: "Integ Tester",
        email: `integ-${crypto.randomUUID()}@example.com`,
        password: "integ-password-123",
      },
    });
    expect(response.status).toBe(200);
    const cookie = response.setCookie
      .map((header) => header.split(";")[0])
      .join("; ");
    expect(cookie).not.toBe("");
    return cookie;
  });

interface WireTodo {
  readonly id: string;
  readonly title: string;
  readonly completed: boolean;
}

const todoIds = (body: unknown): ReadonlyArray<string> =>
  (body as ReadonlyArray<WireTodo>).map((todo) => todo.id);

test(
  "stack exposes frontend, api, hyperdrive, and database branch ids",
  Effect.gen(function* () {
    const { websiteUrl, apiUrl, branchId, hyperdriveId } = yield* stack;

    expect(websiteUrl).toBeString();
    expect(apiUrl).toBeString();
    expect(branchId).toBeString();
    expect(hyperdriveId).toBeString();
  }),
);

test(
  "todos are gated per user and support full CRUD",
  Effect.gen(function* () {
    const { apiUrl } = yield* stack;
    yield* getWhenReady(apiUrl);

    const anonymous = yield* api(apiUrl, "/api/todos");
    expect(anonymous.status).toBe(401);

    const alice = yield* signUpTestUser(apiUrl);
    const bob = yield* signUpTestUser(apiUrl);

    // Create validates and trims the title server-side.
    const blank = yield* api(apiUrl, "/api/todos", {
      method: "POST",
      cookie: alice,
      body: { title: "   " },
    });
    expect(blank.status).toBe(422);

    const title = `Ship the integration test ${crypto.randomUUID()}`;
    const created = yield* api(apiUrl, "/api/todos", {
      method: "POST",
      cookie: alice,
      body: { title: `  ${title}  ` },
    });
    expect(created.status).toBe(201);
    const todo = created.body as WireTodo;
    expect(todo.title).toBe(title);
    expect(todo.completed).toBe(false);

    const aliceList = yield* api(apiUrl, "/api/todos", { cookie: alice });
    expect(aliceList.status).toBe(200);
    expect(todoIds(aliceList.body)).toContain(todo.id);

    // Another user can't see the todo, and the userId-scoped WHERE clauses
    // make it indistinguishable from a missing one when they try to mutate.
    const bobList = yield* api(apiUrl, "/api/todos", { cookie: bob });
    expect(bobList.status).toBe(200);
    expect(todoIds(bobList.body)).not.toContain(todo.id);
    const bobPatch = yield* api(apiUrl, `/api/todos/${todo.id}`, {
      method: "PATCH",
      cookie: bob,
      body: { completed: true },
    });
    expect(bobPatch.status).toBe(404);
    const bobDelete = yield* api(apiUrl, `/api/todos/${todo.id}`, {
      method: "DELETE",
      cookie: bob,
    });
    expect(bobDelete.status).toBe(404);

    const patched = yield* api(apiUrl, `/api/todos/${todo.id}`, {
      method: "PATCH",
      cookie: alice,
      body: { completed: true },
    });
    expect(patched.status).toBe(200);
    expect((patched.body as WireTodo).completed).toBe(true);

    const deleted = yield* api(apiUrl, `/api/todos/${todo.id}`, {
      method: "DELETE",
      cookie: alice,
    });
    expect(deleted.status).toBe(200);
    const afterDelete = yield* api(apiUrl, "/api/todos", { cookie: alice });
    expect(todoIds(afterDelete.body)).not.toContain(todo.id);
  }),
  { timeout: 300_000 },
);

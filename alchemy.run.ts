import * as Alchemy from "alchemy";
import * as Cloudflare from "alchemy/Cloudflare";
import * as Drizzle from "alchemy/Drizzle";
import * as Neon from "alchemy/Neon";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { Path } from "effect/Path";

import { Hyperdrive, Postgres, PostgresLive } from "./backend/src/Db.ts";
import TodoServiceLive, { TodoService } from "./backend/src/TodoService.ts";

export default Alchemy.Stack(
  "VerifiedTodo",
  {
    providers: Layer.mergeAll(
      Cloudflare.providers(),
      Drizzle.providers(),
      Neon.providers(),
    ),
    state: Alchemy.localState(),
  },
  Effect.gen(function* () {
    const { branchId } = yield* Postgres;
    const hd = yield* Hyperdrive;
    const path = yield* Path;
    const stage = yield* Alchemy.Stage;
    const { dev } = yield* Alchemy.AlchemyContext;

    // Account-wide workers.dev subdomain (`wrangler whoami`), from .env or CI.
    // With deterministic worker names it makes both URLs plain strings known
    // before either deploys, so neither needs the other's Output.
    const subdomain = process.env.CLOUDFLARE_WORKERS_SUBDOMAIN;
    if (!dev && subdomain === undefined) {
      return yield* Effect.die(
        new Error(
          "CLOUDFLARE_WORKERS_SUBDOMAIN must be set for cloud deploys (see `wrangler whoami`).",
        ),
      );
    }
    const dnsSafeStage = stage.toLowerCase().replace(/[^a-z0-9-]/g, "-");
    const apiUrl = dev
      ? "http://localhost:1339"
      : `https://verified-todo-api-${dnsSafeStage}.${subdomain}.workers.dev`;
    const websiteUrl = dev
      ? "http://localhost:1337"
      : `https://verified-todo-web-${dnsSafeStage}.${subdomain}.workers.dev`;

    const api = yield* TodoService;

    yield* Cloudflare.Website.Vite("Website", {
      name: `verified-todo-web-${dnsSafeStage}`,
      rootDir: path.resolve(import.meta.dirname, "frontend"),
      dev: { port: 1337, strictPort: true },
      assets: {
        notFoundHandling: "single-page-application",
      },
      env: {
        VITE_API_URL: apiUrl,
      },
    });

    yield* api.bind("FRONTEND_ORIGIN", {
      bindings: [
        { type: "plain_text", name: "FRONTEND_ORIGIN", text: websiteUrl },
      ],
    });

    return {
      apiUrl,
      websiteUrl,
      branchId,
      hyperdriveId: hd.hyperdriveId,
    };
  }).pipe(Effect.provide(TodoServiceLive), Effect.provide(PostgresLive)),
);

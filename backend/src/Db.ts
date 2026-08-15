import * as Alchemy from "alchemy";
import * as Cloudflare from "alchemy/Cloudflare";
import * as Drizzle from "alchemy/Drizzle";
import * as Neon from "alchemy/Neon";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

/** Provider-agnostic Postgres tag; swap providers via `PostgresLive`. */
export class Postgres extends Context.Service<
  Postgres,
  {
    /** Connection origin ready to feed into Cloudflare Hyperdrive. */
    readonly origin: Alchemy.Output<Cloudflare.Hyperdrive.Origin>;
    /** Provider-specific branch identifier, surfaced in stack outputs. */
    readonly branchId: Alchemy.Output<string>;
  }
>()("app/Postgres") {}

const Schema = Drizzle.Schema("app-schema", {
  schema: "./backend/src/schema.ts",
  out: "./migrations",
});

export const NeonPostgresLive = Layer.effect(
  Postgres,
  Effect.gen(function* () {
    const { stage } = yield* Alchemy.Stack;
    const schema = yield* Schema;

    const project = stage.startsWith("pr-")
      ? yield* Neon.Project.ref("app-db", { stage: "staging" })
      : yield* Neon.Project("app-db", {
          region: "aws-us-east-1",
        });

    const branch = yield* Neon.Branch("app-branch", {
      project,
      migrationsDir: schema.out,
    });

    return { origin: branch.origin, branchId: branch.branchId };
  }),
);

/** The active database provider. */
export const PostgresLive = NeonPostgresLive;

export const Hyperdrive = Effect.gen(function* () {
  const { origin } = yield* Postgres;
  return yield* Cloudflare.Hyperdrive.Connection("app-hyperdrive", {
    origin,
    // Hyperdrive's 60s SELECT cache isn't invalidated by writes, and this app
    // reads its own writes.
    caching: { disabled: true },
  });
}).pipe(Effect.provide(PostgresLive));

import { describe, expect, it } from "@effect/vitest";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { Deferred, Effect, Exit, Fiber, Option, Schedule } from "effect";
import { inject } from "vitest";
import { PrismaClient as BasePrismaClient } from "./generated/client/client.js";
import { Prisma, PrismaConnectionError } from "./generated/effect/index.js";

// Pools of one connection: the query after a closed one needs a new connection.
const adapter = (port = Number(new URL(inject("databaseUrl")).port)) =>
  new PrismaMariaDb({
    host: "127.0.0.1",
    port,
    user: "root",
    password: "root",
    database: "test",
    connectionLimit: 1,
    acquireTimeout: 1000,
    // The server has no TLS certificate the driver can check.
    allowPublicKeyRetrieval: true,
  });

const layer = Prisma.layerEffect(Effect.sync(() => ({ adapter: adapter() })));

// Outside the Effect service, so it never joins the transaction under test.
const admin = Effect.acquireRelease(
  Effect.sync(() => new BasePrismaClient({ adapter: adapter() })),
  (client) => Effect.promise(() => client.$disconnect()),
);

const connectionId = (prisma: Prisma["Service"]) =>
  prisma
    .$queryRawUnsafe<Array<{ id: bigint }>>("SELECT connection_id() AS id")
    .pipe(Effect.map((rows) => Number(rows[0]!.id)));

const kill = (client: BasePrismaClient, id: number) =>
  Effect.promise(() => client.$executeRawUnsafe(`KILL ${id}`));

const expectConnectionError = (
  exit: Exit.Exit<unknown, unknown>,
  code: string,
  operation: string,
) => {
  const error = Option.getOrUndefined(Exit.findErrorOption(exit));
  expect(error).toBeInstanceOf(PrismaConnectionError);
  expect((error as PrismaConnectionError).code).toBe(code);
  expect((error as PrismaConnectionError).operation).toBe(operation);
};

describe("a connection closed by MySQL", () => {
  it.live("fails a running raw query, and a retry succeeds", () =>
    Effect.gen(function* () {
      const prisma = yield* Prisma;
      const client = yield* admin;
      const id = yield* connectionId(prisma);
      const query = yield* Effect.forkChild(
        Effect.exit(prisma.$queryRawUnsafe("SELECT sleep(10)")),
      );
      yield* Effect.sleep("200 millis");
      yield* kill(client, id);
      expectConnectionError(
        yield* Fiber.join(query),
        "P2010",
        "$queryRawUnsafe",
      );
      yield* prisma.user.count().pipe(Effect.retry(Schedule.recurs(1)));
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.live("fails a running model operation", () =>
    Effect.gen(function* () {
      const prisma = yield* Prisma;
      const holder = yield* admin;
      const killer = yield* admin;
      const id = yield* connectionId(prisma);
      // The other insert of the same email waits for this transaction.
      const exit = yield* Effect.promise(() =>
        holder.$transaction(async (tx) => {
          await tx.$executeRawUnsafe("INSERT INTO User (email) VALUES ('locked')");
          const query = Effect.runPromiseExit(
            prisma.user.create({ data: { email: "locked" } }),
          );
          await new Promise((resolve) => setTimeout(resolve, 200));
          await Effect.runPromise(kill(killer, id));
          return query;
        }),
      );
      expectConnectionError(exit, "P2039", "create");
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  const steps: Record<
    string,
    {
      readonly code: string;
      readonly run: (
        prisma: Prisma["Service"],
      ) => Effect.Effect<unknown, unknown>;
    }
  > = {
    findMany: { code: "P2039", run: (prisma) => prisma.user.findMany() },
    create: {
      code: "P2039",
      run: (prisma) => prisma.user.create({ data: { email: "closed" } }),
    },
    $queryRawUnsafe: {
      code: "P2010",
      run: (prisma) => prisma.$queryRawUnsafe("SELECT 1 AS one"),
    },
    $commit: { code: "P1017", run: () => Effect.void },
  };
  for (const [operation, { code, run }] of Object.entries(steps)) {
    it.live(`fails ${operation} later in the transaction`, () =>
      Effect.gen(function* () {
        const prisma = yield* Prisma;
        const client = yield* admin;
        const exit = yield* Effect.exit(
          prisma.$transaction(
            Effect.gen(function* () {
              yield* kill(client, yield* connectionId(prisma));
              yield* Effect.sleep("100 millis");
              yield* run(prisma);
            }),
          ),
        );
        expectConnectionError(exit, code, operation);
      }).pipe(Effect.scoped, Effect.provide(layer)),
    );
  }
});

it.live("a full connection pool fails with PrismaConnectionError", () =>
  Effect.gen(function* () {
    const prisma = yield* Prisma;
    const started = yield* Deferred.make<void>();
    const release = yield* Deferred.make<void>();
    const holder = yield* Effect.forkChild(
      prisma.$transaction(
        Deferred.succeed(started, undefined).pipe(
          Effect.andThen(Deferred.await(release)),
        ),
      ),
    );
    yield* Deferred.await(started);
    const exit = yield* Effect.exit(prisma.user.count());
    yield* Deferred.succeed(release, undefined);
    yield* Fiber.join(holder);
    expectConnectionError(exit, "P2039", "count");
  }).pipe(Effect.provide(layer)),
);

it.live("an unreachable server fails with PrismaConnectionError", () =>
  Effect.gen(function* () {
    const prisma = yield* Prisma;
    expectConnectionError(
      yield* Effect.exit(prisma.user.count()),
      "P2039",
      "count",
    );
  }).pipe(Effect.provide(Prisma.layer({ adapter: adapter(1) }))),
);

import { describe, expect, it } from "@effect/vitest";
import { PrismaPg } from "@prisma/adapter-pg";
import { Deferred, Effect, Exit, Fiber, Option } from "effect";
import { inject } from "vitest";
import {
  Prisma,
  PrismaConnectionError,
  PrismaForeignKeyConstraintError,
  PrismaTransactionConflictError,
  PrismaUniqueConstraintError,
} from "./generated/effect/index.js";

const layer = (options?: { url?: string; max?: number }) =>
  Prisma.layer({
    adapter: new PrismaPg({
      connectionString: options?.url ?? inject("databaseUrl"),
      max: options?.max ?? 5,
    }),
  });

const unique = (name: string) => `${name}-${crypto.randomUUID()}`;

const expectUniqueViolation = (
  error: unknown,
  expected: { fields: ReadonlyArray<string>; index: string },
) => {
  expect(error).toBeInstanceOf(PrismaUniqueConstraintError);
  const { code, fields, index } = error as PrismaUniqueConstraintError;
  expect({ code, fields, index }).toStrictEqual({ code: "P2002", ...expected });
};

// Postgres reports the constraint name, never the fields.
describe("unique violations", () => {
  it.live("name the field of a @unique", () =>
    Effect.gen(function* () {
      const prisma = yield* Prisma;
      const data = { email: unique("email") };
      yield* prisma.user.create({ data });
      expectUniqueViolation(
        yield* Effect.flip(prisma.user.create({ data })),
        { fields: ["email"], index: "User_email_key" },
      );
    }).pipe(Effect.provide(layer())),
  );

  it.live("name the field of a constraint renamed with map", () =>
    Effect.gen(function* () {
      const prisma = yield* Prisma;
      const nick = unique("nick");
      yield* prisma.user.create({ data: { email: unique("a"), nick } });
      expectUniqueViolation(
        yield* Effect.flip(
          prisma.user.create({ data: { email: unique("b"), nick } }),
        ),
        { fields: ["nick"], index: "nick_uq" },
      );
    }).pipe(Effect.provide(layer())),
  );

  it.live("name the fields of a primary key", () =>
    Effect.gen(function* () {
      const prisma = yield* Prisma;
      const { id } = yield* prisma.user.create({
        data: { email: unique("a") },
      });
      expectUniqueViolation(
        yield* Effect.flip(
          prisma.user.create({ data: { id, email: unique("b") } }),
        ),
        { fields: ["id"], index: "User_pkey" },
      );
    }).pipe(Effect.provide(layer())),
  );

  it.live("use Prisma names for a renamed table and column", () =>
    Effect.gen(function* () {
      const prisma = yield* Prisma;
      const data = { tenantId: 1, userSlug: unique("slug") };
      yield* prisma.membership.create({ data });
      expectUniqueViolation(
        yield* Effect.flip(prisma.membership.create({ data })),
        {
          fields: ["tenantId", "userSlug"],
          index: "memberships_tenant_id_userSlug_key",
        },
      );
    }).pipe(Effect.provide(layer())),
  );

  it.live("have no fields when Prisma shortened the constraint name", () =>
    Effect.gen(function* () {
      const prisma = yield* Prisma;
      const data = {
        externalBillingProviderName: unique("name"),
        externalBillingProviderAccount: "account",
      };
      yield* prisma.subscription.create({ data });
      expectUniqueViolation(
        yield* Effect.flip(prisma.subscription.create({ data })),
        {
          fields: [],
          index:
            "Subscription_externalBillingProviderName_externalBillingPro_key",
        },
      );
    }).pipe(Effect.provide(layer())),
  );
});

it.live("a missing relation fails with PrismaForeignKeyConstraintError", () =>
  Effect.gen(function* () {
    const prisma = yield* Prisma;
    const error = yield* Effect.flip(
      prisma.post.create({ data: { title: "orphan", authorId: -1 } }),
    );
    expect(error).toBeInstanceOf(PrismaForeignKeyConstraintError);
    expect(error.code).toBe("P2003");
  }).pipe(Effect.provide(layer())),
);

it.live("an unreachable server fails with PrismaConnectionError", () =>
  Effect.gen(function* () {
    const prisma = yield* Prisma;
    const error = yield* Effect.flip(prisma.user.count());
    expect(error).toBeInstanceOf(PrismaConnectionError);
    expect(error.code).toBe("P1001");
  }).pipe(
    Effect.provide(layer({ url: "postgresql://nobody:none@127.0.0.1:1/none" })),
  ),
);

describe("transactions", () => {
  it.live("commit on success and roll back on failure", () =>
    Effect.gen(function* () {
      const prisma = yield* Prisma;
      const [kept, dropped] = [unique("kept"), unique("dropped")];
      yield* prisma.$transaction(prisma.user.create({ data: { email: kept } }));
      const exit = yield* Effect.exit(
        prisma.$transaction(
          prisma.user
            .create({ data: { email: dropped } })
            .pipe(Effect.andThen(Effect.fail("boom"))),
        ),
      );
      expect(exit).toStrictEqual(Exit.fail("boom"));

      const users = yield* prisma.user.findMany({
        where: { email: { in: [kept, dropped] } },
      });
      expect(users.map(({ email }) => email)).toStrictEqual([kept]);
    }).pipe(Effect.provide(layer())),
  );

  it.live("run at the requested isolation level", () =>
    Effect.gen(function* () {
      const prisma = yield* Prisma;
      const rows = yield* prisma.$transactionWith(
        prisma.$queryRawUnsafe("SHOW transaction_isolation"),
        { isolationLevel: "Serializable" },
      );
      expect(rows).toStrictEqual([{ transaction_isolation: "serializable" }]);
    }).pipe(Effect.provide(layer())),
  );

  // Both read before either writes, so Postgres must reject one of them.
  it.live("that conflict fail with PrismaTransactionConflictError", () =>
    Effect.gen(function* () {
      const prisma = yield* Prisma;
      const tenantId = 2;
      const attempt = (
        mine: Deferred.Deferred<void>,
        other: Deferred.Deferred<void>,
      ) =>
        prisma
          .$transactionWith(
            Effect.gen(function* () {
              yield* prisma.membership.count({ where: { tenantId } });
              yield* Deferred.succeed(mine, undefined);
              yield* Deferred.await(other);
              yield* prisma.membership.create({
                data: { tenantId, userSlug: unique("slug") },
              });
            }),
            { isolationLevel: "Serializable" },
          )
          .pipe(Effect.exit);

      const first = yield* Deferred.make<void>();
      const second = yield* Deferred.make<void>();
      const exits = yield* Effect.all(
        [attempt(first, second), attempt(second, first)],
        { concurrency: "unbounded" },
      );

      const failures = exits.filter(Exit.isFailure);
      expect(failures).toHaveLength(1);
      const error = Option.getOrThrow(Exit.findErrorOption(failures[0]!));
      expect(error).toBeInstanceOf(PrismaTransactionConflictError);
      expect(yield* prisma.membership.count({ where: { tenantId } })).toBe(1);
    }).pipe(Effect.provide(layer())),
  );

  it.live("that outlive their timeout fail with P2028", () =>
    Effect.gen(function* () {
      const prisma = yield* Prisma;
      const error = yield* Effect.flip(
        prisma.$transactionWith(
          Effect.sleep("100 millis").pipe(Effect.andThen(prisma.user.count())),
          { timeout: 20 },
        ),
      );
      expect(error).toBeInstanceOf(PrismaConnectionError);
      expect(error.code).toBe("P2028");
    }).pipe(Effect.provide(layer())),
  );

  it.live("that cannot start within maxWait fail with P2028", () =>
    Effect.gen(function* () {
      const prisma = yield* Prisma;
      const started = yield* Deferred.make<void>();
      const release = yield* Deferred.make<void>();
      // Holds the only connection of the pool.
      const holder = yield* Effect.forkChild(
        prisma.$transaction(
          Deferred.succeed(started, undefined).pipe(
            Effect.andThen(Deferred.await(release)),
          ),
        ),
      );
      yield* Deferred.await(started);
      const error = yield* Effect.flip(
        prisma.$transactionWith(prisma.user.count(), { maxWait: 50 }),
      );
      yield* Deferred.succeed(release, undefined);
      yield* Fiber.join(holder);

      expect(error).toBeInstanceOf(PrismaConnectionError);
      expect(error.code).toBe("P2028");
      expect(error.operation).toBe("$transaction");
    }).pipe(Effect.provide(layer({ max: 1 }))),
  );
});

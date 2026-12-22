import { describe, expect, it } from "@effect/vitest";
import { Effect, Exit, Option } from "effect";
import { brokenAdapter, DriverAdapterError } from "./brokenAdapter.js";
import {
  Prisma,
  PrismaConnectionError,
  PrismaTransactionConflictError,
} from "./generated/effect/index.js";
import { Prisma as PrismaNamespace } from "./generated/client/client.js";

const cases = [
  { code: "P1001", cause: { kind: "DatabaseNotReachable" } },
  { code: "P1008", cause: { kind: "SocketTimeout" } },
  { code: "P1017", cause: { kind: "ConnectionClosed" } },
  { code: "P2036", cause: { kind: "GenericJs", id: 1 } },
  { code: "P2037", cause: { kind: "TooManyConnections", cause: "limit" } },
] as const;

const expectConnectionError = (
  exit: Exit.Exit<unknown, unknown>,
  code: string,
  operation: string,
) => {
  const error = Option.getOrUndefined(Exit.findErrorOption(exit));
  expect(error).toBeInstanceOf(PrismaConnectionError);
  expect((error as PrismaConnectionError).operation).toBe(operation);
  expect((error as PrismaConnectionError).cause.code).toBe(code);
};

describe("connection-level errors", () => {
  for (const { code, cause } of cases) {
    describe(`${cause.kind} (${code})`, () => {
      const layer = Prisma.layer({ adapter: brokenAdapter(cause) });

      it.effect("create fails with PrismaConnectionError", () =>
        Effect.gen(function* () {
          const prisma = yield* Prisma;
          const exit = yield* Effect.exit(
            prisma.user.create({ data: { email: `${code}@example.com` } }),
          );
          expectConnectionError(exit, code, "create");
        }).pipe(Effect.provide(layer)),
      );

      it.effect("update fails with PrismaConnectionError", () =>
        Effect.gen(function* () {
          const prisma = yield* Prisma;
          const exit = yield* Effect.exit(
            prisma.user.update({ where: { id: 1 }, data: { name: "x" } }),
          );
          expectConnectionError(exit, code, "update");
        }).pipe(Effect.provide(layer)),
      );

      it.effect("findMany fails with PrismaConnectionError", () =>
        Effect.gen(function* () {
          const prisma = yield* Prisma;
          const exit = yield* Effect.exit(prisma.user.findMany());
          expectConnectionError(exit, code, "findMany");
        }).pipe(Effect.provide(layer)),
      );

      it.effect("$queryRaw fails with PrismaConnectionError", () =>
        Effect.gen(function* () {
          const prisma = yield* Prisma;
          const exit = yield* Effect.exit(prisma.$queryRaw(PrismaNamespace.sql`SELECT 1`));
          // Raw queries wrap every adapter error in P2010
          expectConnectionError(exit, "P2010", "$queryRaw");
        }).pipe(Effect.provide(layer)),
      );
    });
  }

  // Every other mapper, with a single code.
  describe("other operations", () => {
    const layer = Prisma.layer({
      adapter: brokenAdapter({ kind: "ConnectionClosed" }),
    });
    const operations: Record<
      string,
      (prisma: Prisma["Service"]) => Effect.Effect<unknown, unknown>
    > = {
      findUniqueOrThrow: (prisma: Prisma["Service"]) =>
        prisma.user.findUniqueOrThrow({ where: { id: 1 } }),
      upsert: (prisma: Prisma["Service"]) =>
        prisma.user.upsert({
          where: { id: 1 },
          create: { email: "upsert@example.com" },
          update: {},
        }),
      delete: (prisma: Prisma["Service"]) =>
        prisma.user.delete({ where: { id: 1 } }),
      deleteMany: (prisma: Prisma["Service"]) => prisma.user.deleteMany(),
      updateMany: (prisma: Prisma["Service"]) =>
        prisma.user.updateMany({ data: { name: "x" } }),
      $executeRaw: (prisma: Prisma["Service"]) =>
        prisma.$executeRaw(PrismaNamespace.sql`DELETE FROM User`),
    };

    for (const [operation, run] of Object.entries(operations)) {
      it.effect(`${operation} fails with PrismaConnectionError`, () =>
        Effect.gen(function* () {
          const prisma = yield* Prisma;
          const exit = yield* Effect.exit(run(prisma));
          const code = operation === "$executeRaw" ? "P2010" : "P1017";
          expectConnectionError(exit, code, operation);
        }).pipe(Effect.provide(layer)),
      );
    }
  });

  it.effect("a link lost while opening a transaction fails typed", () =>
    Effect.gen(function* () {
      const adapter = brokenAdapter(
        { kind: "ConnectionClosed" },
        new Set(["startTransaction"]),
      );
      const exit = yield* Effect.exit(
        Effect.gen(function* () {
          const prisma = yield* Prisma;
          return yield* prisma.$transaction(
            prisma.$queryRaw(PrismaNamespace.sql`SELECT 1`),
          );
        }).pipe(Effect.provide(Prisma.layer({ adapter }))),
      );
      expectConnectionError(exit, "P1017", "$transaction");
    }),
  );

  it.effect("a link lost while committing fails typed", () =>
    Effect.gen(function* () {
      const adapter = brokenAdapter(
        { kind: "ConnectionClosed" },
        new Set(["commit"]),
      );
      const exit = yield* Effect.exit(
        Effect.gen(function* () {
          const prisma = yield* Prisma;
          return yield* prisma.$transaction(
            prisma.$queryRaw(PrismaNamespace.sql`SELECT 1`),
          );
        }).pipe(Effect.provide(Prisma.layer({ adapter }))),
      );
      expectConnectionError(exit, "P1017", "$commit");
      const error = Option.getOrUndefined(Exit.findErrorOption(exit));
      expect(
        (error as PrismaConnectionError).cause.meta?.["driverAdapterError"],
      ).toBeInstanceOf(DriverAdapterError);
    }),
  );

  it.effect("a link lost while rolling back keeps the original failure", () =>
    Effect.gen(function* () {
      const adapter = brokenAdapter(
        { kind: "ConnectionClosed" },
        new Set(["rollback"]),
      );
      const exit = yield* Effect.exit(
        Effect.gen(function* () {
          const prisma = yield* Prisma;
          return yield* prisma.$transaction(
            prisma
              .$queryRaw(PrismaNamespace.sql`SELECT 1`)
              .pipe(Effect.andThen(Effect.fail("boom"))),
          );
        }).pipe(Effect.provide(Prisma.layer({ adapter }))),
      );
      // Prisma ignores the rollback error and rejects with the body's failure.
      expect(exit).toStrictEqual(Exit.fail("boom"));
    }),
  );

  it.effect("a write conflict at commit fails typed", () =>
    Effect.gen(function* () {
      const adapter = brokenAdapter(
        { kind: "TransactionWriteConflict" },
        new Set(["commit"]),
      );
      const exit = yield* Effect.exit(
        Effect.gen(function* () {
          const prisma = yield* Prisma;
          return yield* prisma.$transaction(
            prisma.$queryRaw(PrismaNamespace.sql`SELECT 1`),
          );
        }).pipe(Effect.provide(Prisma.layer({ adapter }))),
      );
      const error = Option.getOrUndefined(Exit.findErrorOption(exit));
      expect(error).toBeInstanceOf(PrismaTransactionConflictError);
      expect((error as PrismaTransactionConflictError).operation).toBe(
        "$commit",
      );
    }),
  );

  // Codes only the database knows. The postgres, mysql and sqlserver suites get
  // some of them from a real server.
  const databaseCauses = [
    { kind: "postgres", code: "08006", severity: "FATAL", message: "" },
    { kind: "postgres", code: "57P01", severity: "FATAL", message: "" },
    { kind: "postgres", code: "57P03", severity: "FATAL", message: "" },
    { kind: "mysql", code: 1053, state: "08S01", message: "" },
    { kind: "mssql", code: 596, message: "" },
    { kind: "mssql", code: 6005, message: "" },
  ];
  for (const cause of databaseCauses) {
    const { kind, code } = cause;

    it.effect(`${kind} ${code} fails with PrismaConnectionError`, () =>
      Effect.gen(function* () {
        const prisma = yield* Prisma;
        expectConnectionError(
          yield* Effect.exit(prisma.user.findMany()),
          "P2039",
          "findMany",
        );
        expectConnectionError(
          yield* Effect.exit(prisma.$queryRaw(PrismaNamespace.sql`SELECT 1`)),
          "P2010",
          "$queryRaw",
        );
      }).pipe(Effect.provide(Prisma.layer({ adapter: brokenAdapter(cause) }))),
    );

    it.effect(`${kind} ${code} at commit fails typed`, () =>
      Effect.gen(function* () {
        const prisma = yield* Prisma;
        const exit = yield* Effect.exit(
          prisma.$transaction(
            prisma.$queryRaw(PrismaNamespace.sql`SELECT 1`),
          ),
        );
        expectConnectionError(exit, "P1017", "$commit");
      }).pipe(
        Effect.provide(
          Prisma.layer({ adapter: brokenAdapter(cause, new Set(["commit"])) }),
        ),
      ),
    );
  }

  it.effect("another Postgres error is still a defect", () =>
    Effect.gen(function* () {
      const prisma = yield* Prisma;
      const exit = yield* Effect.exit(prisma.user.findMany());
      expect(Option.isNone(Exit.findErrorOption(exit))).toBe(true);
      expect(Exit.hasDies(exit)).toBe(true);
    }).pipe(
      Effect.provide(
        Prisma.layer({
          // query_canceled: the connection is still open
          adapter: brokenAdapter({
            kind: "postgres",
            code: "57014",
            severity: "ERROR",
            message: "canceling statement",
          }),
        }),
      ),
    ),
  );

  it.effect("an unmapped adapter error at commit is still a defect", () =>
    Effect.gen(function* () {
      const adapter = brokenAdapter(
        { kind: "sqlite", extendedCode: 1, message: "disk I/O error" },
        new Set(["commit"]),
      );
      const exit = yield* Effect.exit(
        Effect.gen(function* () {
          const prisma = yield* Prisma;
          return yield* prisma.$transaction(
            prisma.$queryRaw(PrismaNamespace.sql`SELECT 1`),
          );
        }).pipe(Effect.provide(Prisma.layer({ adapter }))),
      );
      expect(Option.isNone(Exit.findErrorOption(exit))).toBe(true);
      expect(Exit.hasDies(exit)).toBe(true);
    }),
  );

  it.effect("a raw query failing for another reason is still a defect", () =>
    Effect.gen(function* () {
      const adapter = brokenAdapter({
        kind: "sqlite",
        extendedCode: 1,
        message: "syntax error",
      });
      const exit = yield* Effect.exit(
        Effect.gen(function* () {
          const prisma = yield* Prisma;
          return yield* prisma.$queryRaw(PrismaNamespace.sql`SELECT 1`);
        }).pipe(Effect.provide(Prisma.layer({ adapter }))),
      );
      expect(Option.isNone(Exit.findErrorOption(exit))).toBe(true);
      expect(Exit.hasDies(exit)).toBe(true);
    }),
  );
});

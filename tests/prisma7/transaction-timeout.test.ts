import { describe, expect, it } from "@effect/vitest";
import { Effect, Exit } from "effect";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import {
  Prisma,
  PrismaTransactionTimeoutError,
} from "./generated/effect/index.js";

// In memory: these transactions must not lock the database the other test
// files share.
const layer = Prisma.layer({ adapter: new PrismaLibSql({ url: ":memory:" }) });

// Outlives the transaction timeout in real time; the test clock is virtual.
const options = { timeout: 20 };
const expire = Effect.promise(
  () => new Promise((resolve) => setTimeout(resolve, 100)),
);

describe("expired transactions", () => {
  const operations: Record<
    string,
    (prisma: Prisma["Service"]) => Effect.Effect<unknown, unknown>
  > = {
    $commit: () => Effect.void,
    $queryRawUnsafe: (prisma) => prisma.$queryRawUnsafe("SELECT 1"),
    findMany: (prisma) => prisma.user.findMany(),
    findUniqueOrThrow: (prisma) =>
      prisma.user.findUniqueOrThrow({ where: { id: 1 } }),
    create: (prisma) =>
      prisma.user.create({ data: { email: "expired@example.com" } }),
    update: (prisma) =>
      prisma.user.update({ where: { id: 1 }, data: { name: "x" } }),
    delete: (prisma) => prisma.user.delete({ where: { id: 1 } }),
    deleteMany: (prisma) => prisma.user.deleteMany(),
    updateMany: (prisma) => prisma.user.updateMany({ data: { name: "x" } }),
  };

  for (const [operation, run] of Object.entries(operations)) {
    it.effect(`${operation} fails with PrismaTransactionTimeoutError`, () =>
      Effect.gen(function* () {
        const prisma = yield* Prisma;
        const error = yield* Effect.flip(
          prisma.$transactionWith(
            expire.pipe(Effect.andThen(run(prisma))),
            options,
          ),
        );
        expect(error).toBeInstanceOf(PrismaTransactionTimeoutError);
        const timeout = error as PrismaTransactionTimeoutError;
        expect(timeout.operation).toBe(operation);
        expect(timeout.cause.code).toBe("P2028");
      }).pipe(Effect.provide(layer)),
    );
  }

  it.effect("rolling back keeps the original failure", () =>
    Effect.gen(function* () {
      const prisma = yield* Prisma;
      const exit = yield* Effect.exit(
        prisma.$transactionWith(
          expire.pipe(Effect.andThen(Effect.fail("boom"))),
          options,
        ),
      );
      expect(exit).toStrictEqual(Exit.fail("boom"));
    }).pipe(Effect.provide(layer)),
  );
});

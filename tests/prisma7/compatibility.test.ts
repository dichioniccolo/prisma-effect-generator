import { describe, expect, it } from "@effect/vitest";
import { Effect, Match } from "effect";
import {
  Prisma,
  PrismaConnectionError,
  type PrismaError,
  type PrismaFindError,
} from "./generated/effect/index.js";

// Code written against 2.2.0. If it stops compiling or passing, the change to
// the generated client is breaking and needs a major version.

export const findErrorTag = (
  error: PrismaFindError,
): "PrismaConnectionError" => error._tag;

export const status = Match.type<PrismaError>().pipe(
  Match.tagsExhaustive({
    PrismaValueTooLongError: () => 400,
    PrismaUniqueConstraintError: () => 409,
    PrismaForeignKeyConstraintError: () => 409,
    PrismaDbConstraintError: () => 409,
    PrismaInputValidationError: () => 400,
    PrismaMissingRequiredValueError: () => 400,
    PrismaRelationViolationError: () => 409,
    PrismaRelatedRecordNotFoundError: () => 404,
    PrismaValueOutOfRangeError: () => 400,
    PrismaConnectionError: () => 503,
    PrismaRecordNotFoundError: () => 404,
    PrismaTransactionConflictError: () => 409,
  }),
);

export const infallible: Effect.Effect<unknown, never, Prisma> = Effect.gen(
  function* () {
    const prisma = yield* Prisma;
    return yield* prisma.user.findMany();
  },
).pipe(Effect.catchTag("PrismaConnectionError", () => Effect.succeed([])));

describe("error constructors", () => {
  // Tests often build errors from partial data behind a cast.
  const build = (props?: Record<string, unknown>) =>
    new PrismaConnectionError(
      props as unknown as ConstructorParameters<
        typeof PrismaConnectionError
      >[0],
    );

  it("never throw", () => {
    expect(build()._tag).toBe("PrismaConnectionError");
    expect(build({})._tag).toBe("PrismaConnectionError");
    expect(build({ operation: 1 }).operation).toBe(1);
  });

  it("keep what they are given", () => {
    const cause = { code: "P1001" };
    const error = build({ cause, message: "down", extra: true });
    expect(error.cause).toBe(cause);
    expect(error.code).toBe("P1001");
    expect(error.message).toBe("down");
    expect(error).toHaveProperty("extra", true);
    // cause and message stay out of the enumerable keys
    expect(Object.keys(error).sort()).toStrictEqual([
      "_tag",
      "extra",
      "model",
      "operation",
    ]);
  });
});

import { describe, expect, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { brokenAdapter } from "./brokenAdapter.js";
import {
  Prisma,
  PrismaConnectionError,
  PrismaRecordNotFoundError,
  PrismaUniqueConstraintError,
} from "./generated/effect/index.js";
import { Prisma as PrismaNamespace } from "./generated/client/client.js";

const createUser = Effect.gen(function* () {
  const prisma = yield* Prisma;
  return yield* prisma.user.create({ data: { email: "a@example.com" } });
});

const uniqueViolation = (cause: Record<string, unknown>) =>
  createUser.pipe(
    Effect.flip,
    Effect.provide(
      Prisma.layer({
        adapter: brokenAdapter({ kind: "UniqueConstraintViolation", ...cause }),
      }),
    ),
    Effect.map((error) => {
      expect(error).toBeInstanceOf(PrismaUniqueConstraintError);
      return error as PrismaUniqueConstraintError;
    }),
  );

describe("PrismaUniqueConstraintError fields", () => {
  // What the Postgres and MariaDB adapters report.
  it.effect("are resolved from the constraint name", () =>
    Effect.gen(function* () {
      const error = yield* uniqueViolation({
        constraint: { index: "memberships_tenant_id_slug_key" },
      });
      expect(error.fields).toStrictEqual(["tenantId", "slug"]);
      expect(error.index).toBe("memberships_tenant_id_slug_key");
    }),
  );

  it.effect("are empty for a constraint missing from the schema", () =>
    Effect.gen(function* () {
      const error = yield* uniqueViolation({ constraint: { index: "other" } });
      expect(error.fields).toStrictEqual([]);
      expect(error.index).toBe("other");
    }),
  );

  it.effect("are empty when the adapter reports no constraint", () =>
    Effect.gen(function* () {
      const error = yield* uniqueViolation({});
      expect(error.fields).toStrictEqual([]);
      expect(error.index).toBeUndefined();
    }),
  );

  it.effect("lose the quotes Postgres puts around column names", () =>
    Effect.gen(function* () {
      const error = yield* uniqueViolation({
        constraint: { fields: ['"authorId"'] },
      });
      expect(error.fields).toStrictEqual(["authorId"]);
    }),
  );
});

describe("error schemas", () => {
  const cause = new PrismaNamespace.PrismaClientKnownRequestError("failed", {
    code: "P2002",
    clientVersion: "7",
    meta: { driverAdapterError: new Error("driver detail") },
  });

  it("can be built without the constraint", () => {
    const error = new PrismaUniqueConstraintError({
      cause,
      operation: "create",
      model: "User",
    });
    expect(error.fields).toStrictEqual([]);
    expect(error.cause).toBe(cause);
  });

  it("accept a stand-in cause, as tests may pass", () => {
    const fake = {
      code: "P1001",
    } as PrismaNamespace.PrismaClientKnownRequestError;
    const error = new PrismaConnectionError({
      cause: fake,
      operation: "findMany",
      model: "User",
    });
    expect(error.cause).toBe(fake);
    expect(error.code).toBe("P1001");
  });

  it.effect("round-trip through JSON without meta", () =>
    Effect.gen(function* () {
      const codec = Schema.toCodecJson(
        Schema.Union([PrismaUniqueConstraintError, PrismaRecordNotFoundError]),
      );
      const json = yield* Schema.encodeEffect(codec)(
        new PrismaUniqueConstraintError({
          cause,
          operation: "create",
          model: "User",
          fields: ["email"],
        }),
      );
      expect(json).toStrictEqual({
        _tag: "PrismaUniqueConstraintError",
        cause: { message: "failed", code: "P2002", clientVersion: "7" },
        operation: "create",
        model: "User",
        fields: ["email"],
      });

      const decoded = yield* Schema.decodeUnknownEffect(codec)(json);
      expect(decoded).toBeInstanceOf(PrismaUniqueConstraintError);
      expect(decoded.code).toBe("P2002");
      expect(decoded.cause).toBeInstanceOf(
        PrismaNamespace.PrismaClientKnownRequestError,
      );
    }),
  );
});

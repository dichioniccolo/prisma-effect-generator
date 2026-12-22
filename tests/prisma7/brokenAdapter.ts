import { PrismaLibSql } from "@prisma/adapter-libsql";

// Prisma recognises driver adapter failures by shape: an error named
// "DriverAdapterError" whose `cause` carries the adapter error kind. It turns
// each kind into a request error code (ConnectionClosed is P1017, and so on).
export class DriverAdapterError extends Error {
  override name = "DriverAdapterError";
  constructor(override readonly cause: Record<string, unknown>) {
    super(String(cause.kind));
  }
}

// Wraps `target` so that the methods named in `failing` throw `cause`, and
// does the same for the transactions it starts.
const breakMethods = <T extends object>(
  target: T,
  failing: ReadonlySet<PropertyKey>,
  cause: Record<string, unknown>,
): T =>
  new Proxy(target, {
    get(inner, key, receiver) {
      if (failing.has(key)) {
        return async () => {
          throw new DriverAdapterError(cause);
        };
      }
      const value = Reflect.get(inner, key, receiver);
      if (typeof value !== "function") return value;
      // Call through to the target: libSQL's classes use private fields.
      if (key !== "startTransaction") return value.bind(inner);
      return async (...args: Array<unknown>) =>
        breakMethods(await value.apply(inner, args), failing, cause);
    },
  });

// A libSQL adapter whose connection is gone: by default every query fails
// with `cause`.
export const brokenAdapter = (
  cause: Record<string, unknown>,
  failing: ReadonlySet<PropertyKey> = new Set(["queryRaw", "executeRaw"]),
) => {
  // In memory: a transaction left open by a failed commit must not lock the
  // database the other test files share.
  const factory = new PrismaLibSql({ url: ":memory:" });
  return new Proxy(factory, {
    get(target, key, receiver) {
      if (key !== "connect") return Reflect.get(target, key, receiver);
      return async () => breakMethods(await target.connect(), failing, cause);
    },
  });
};

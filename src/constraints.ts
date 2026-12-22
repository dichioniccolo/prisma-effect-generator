import type { DMMF } from "@prisma/generator-helper";
import { Array, Option, pipe } from "effect";

/** The parts of a DMMF model that name its table and columns. */
export type ConstraintModel = Pick<DMMF.Model, "name" | "dbName"> & {
  readonly fields: ReadonlyArray<Pick<DMMF.Field, "name" | "dbName">>;
};

/** The parts of a DMMF index that identify a constraint. */
export type ConstraintIndex = Pick<DMMF.Index, "model" | "type"> & {
  readonly dbName?: string | undefined;
  readonly fields: ReadonlyArray<{ readonly name: string }>;
};

type Entry<A> = readonly [key: string, value: A];

const tableName = (model: ConstraintModel): string =>
  model.dbName ?? model.name;

/**
 * Database name of each unique constraint and primary key, with the Prisma
 * fields it covers. Follows Prisma's default naming unless `map` sets a name.
 *
 * A name used for different fields on two tables is left out, since the name
 * alone cannot tell them apart. Prisma also shortens names over the database's
 * limit; those are simply never matched.
 */
export const uniqueConstraints = (
  models: ReadonlyArray<ConstraintModel>,
  indexes: ReadonlyArray<ConstraintIndex>,
): ReadonlyArray<Entry<ReadonlyArray<string>>> => {
  const entries = Array.flatMap(indexes, (index) => {
    if (index.type !== "unique" && index.type !== "id") return [];
    return pipe(
      Array.findFirst(models, (model) => model.name === index.model),
      Option.map((model): Entry<ReadonlyArray<string>> => {
        const fields = index.fields.map((field) => field.name);
        const columns = fields.map(
          (name) =>
            model.fields.find((field) => field.name === name)?.dbName ?? name,
        );
        const defaultName =
          index.type === "id"
            ? `${tableName(model)}_pkey`
            : `${[tableName(model), ...columns].join("_")}_key`;
        return [index.dbName ?? defaultName, fields];
      }),
      Option.toArray,
    );
  });
  return entries.filter(
    ([name], position) =>
      !entries.some(
        ([other], otherPosition) =>
          other === name && otherPosition !== position,
      ),
  );
};

/** `table.column` of each column renamed with `@map`, with its Prisma field. */
export const renamedColumns = (
  models: ReadonlyArray<ConstraintModel>,
): ReadonlyArray<Entry<string>> =>
  Array.flatMap(models, (model) =>
    Array.flatMap(model.fields, ({ name, dbName }) =>
      dbName && dbName !== name
        ? [[`${tableName(model)}.${dbName}`, name] as const]
        : [],
    ),
  );

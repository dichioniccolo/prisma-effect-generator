import { describe, expect, it } from "@effect/vitest";
import { renamedColumns, uniqueConstraints } from "../../src/constraints.js";
import { datamodel } from "./datamodel.js";

const { models, indexes } = datamodel;

describe("uniqueConstraints", () => {
  it("names constraints as Prisma does, from table and column names", () => {
    expect(uniqueConstraints(models, indexes)).toStrictEqual([
      ["users_pkey", ["id"]],
      ["users_email_key", ["email"]],
      ["users_tenant_id_slug_key", ["tenantId", "slug"]],
      ["Post_pkey", ["id"]],
      ["post_slug", ["slug"]],
    ]);
  });

  it("leaves out a name shared by two constraints", () => {
    const shared = (model: string, field: string) =>
      ({
        model,
        type: "unique",
        dbName: "shared",
        fields: [{ name: field }],
      }) as const;
    expect(
      uniqueConstraints(models, [shared("User", "email"), shared("Post", "slug")]),
    ).toStrictEqual([]);
  });
});

describe("renamedColumns", () => {
  it("lists only the columns renamed with @map", () => {
    expect(renamedColumns(models)).toStrictEqual([
      ["users.tenant_id", "tenantId"],
    ]);
  });
});

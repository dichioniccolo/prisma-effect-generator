import type { GenerateInput } from "../../src/generate.js";

/** Two models with a mapped table, a mapped column and each kind of index. */
export const datamodel: GenerateInput["dmmf"]["datamodel"] = {
  models: [
    {
      name: "User",
      dbName: "users",
      fields: [
        { name: "id" },
        { name: "email" },
        { name: "tenantId", dbName: "tenant_id" },
        { name: "slug" },
      ],
    },
    { name: "Post", dbName: null, fields: [{ name: "id" }, { name: "slug" }] },
  ],
  indexes: [
    { model: "User", type: "id", fields: [{ name: "id" }] },
    { model: "User", type: "unique", fields: [{ name: "email" }] },
    {
      model: "User",
      type: "unique",
      fields: [{ name: "tenantId" }, { name: "slug" }],
    },
    { model: "User", type: "normal", fields: [{ name: "slug" }] },
    { model: "Post", type: "id", fields: [{ name: "id" }] },
    {
      model: "Post",
      type: "unique",
      dbName: "post_slug",
      fields: [{ name: "slug" }],
    },
  ],
};

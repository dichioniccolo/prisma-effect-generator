import path from "node:path";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: path.join(__dirname, "schema.prisma"),
  datasource: {
    // Set by globalSetup.ts. `prisma generate` never connects.
    url: process.env["DATABASE_URL"] ?? "postgresql://unused",
  },
});

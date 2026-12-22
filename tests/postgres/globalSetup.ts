import type { TestProject } from "vitest/node";
import { startDatabaseServer } from "../support/databaseServer.js";

declare module "vitest" {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

export default async function setup(project: TestProject) {
  const { url, stop } = await startDatabaseServer(import.meta.dirname, {
    image: "postgres:18-alpine",
    port: 5432,
    env: { POSTGRES_PASSWORD: "postgres", POSTGRES_DB: "test" },
    // Over TCP: the image first runs a temporary server on a socket only.
    ready: ["pg_isready", "--host=127.0.0.1", "--dbname=test"],
    tmpfs: ["/var/lib/postgresql"],
    args: ["-c", "fsync=off"],
    url: (port) => `postgresql://postgres:postgres@127.0.0.1:${port}/test`,
  });
  project.provide("databaseUrl", url);
  return stop;
}

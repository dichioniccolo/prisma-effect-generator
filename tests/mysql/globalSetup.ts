import type { TestProject } from "vitest/node";
import { startDatabaseServer } from "../support/databaseServer.js";

declare module "vitest" {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

export default async function setup(project: TestProject) {
  const { url, stop } = await startDatabaseServer(import.meta.dirname, {
    image: "mysql:8.4",
    port: 3306,
    env: { MYSQL_ROOT_PASSWORD: "root", MYSQL_DATABASE: "test" },
    // Over TCP: the image first runs a temporary server on a socket only.
    ready: ["mysql", "--host=127.0.0.1", "--password=root", "--execute=SELECT 1"],
    tmpfs: ["/var/lib/mysql"],
    url: (port) => `mysql://root:root@127.0.0.1:${port}/test`,
  });
  project.provide("databaseUrl", url);
  return stop;
}

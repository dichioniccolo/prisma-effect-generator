import type { TestProject } from "vitest/node";
import { startDatabaseServer } from "../support/databaseServer.js";

declare module "vitest" {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

export default async function setup(project: TestProject) {
  const { url, stop } = await startDatabaseServer(import.meta.dirname, {
    image: "mcr.microsoft.com/mssql/server:2022-latest",
    port: 1433,
    env: { ACCEPT_EULA: "Y", MSSQL_SA_PASSWORD: "Passw0rd!" },
    ready: [
      "/opt/mssql-tools18/bin/sqlcmd",
      "-C",
      "-U",
      "sa",
      "-P",
      "Passw0rd!",
      "-Q",
      "SELECT 1",
    ],
    url: (port) =>
      `sqlserver://127.0.0.1:${port};database=master;user=sa;password=Passw0rd!;trustServerCertificate=true`,
  });
  project.provide("databaseUrl", url);
  return stop;
}

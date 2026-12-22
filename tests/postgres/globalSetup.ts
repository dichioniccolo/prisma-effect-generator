import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import EmbeddedPostgres from "embedded-postgres";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });

/**
 * Starts a real Postgres server for the suite, with the schema applied. The
 * binaries come from npm, so nothing has to be installed on the machine.
 */
export default async function setup(project: TestProject) {
  const databaseDir = await mkdtemp(join(tmpdir(), "prisma-effect-postgres-"));
  const port = await freePort();
  const logs: Array<unknown> = [];
  const postgres = new EmbeddedPostgres({
    databaseDir,
    port,
    user: "postgres",
    password: "postgres",
    persistent: false,
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    // The data is thrown away: do not wait for the disk.
    postgresFlags: ["-c", "fsync=off", "-c", "listen_addresses=127.0.0.1"],
    onLog: (message) => logs.push(message),
    onError: (error) => logs.push(error),
  });
  const teardown = async () => {
    await postgres.stop();
    await rm(databaseDir, { recursive: true, force: true });
  };

  try {
    await postgres.initialise();
    await postgres.start();
    await postgres.createDatabase("test");
    const databaseUrl = `postgresql://postgres:postgres@127.0.0.1:${port}/test`;
    await promisify(execFile)("pnpm", ["exec", "prisma", "db", "push"], {
      cwd: import.meta.dirname,
      env: { ...process.env, DATABASE_URL: databaseUrl },
    });
    project.provide("databaseUrl", databaseUrl);
  } catch (error) {
    console.error(logs.join("\n"));
    await teardown().catch(() => undefined);
    throw error;
  }

  return teardown;
}

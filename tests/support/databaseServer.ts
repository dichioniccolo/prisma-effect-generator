import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

interface DatabaseServer {
  readonly image: string;
  /** The port the server listens on inside the container. */
  readonly port: number;
  readonly env: Readonly<Record<string, string>>;
  /** Command run in the container; it succeeds once the server is ready. */
  readonly ready: ReadonlyArray<string>;
  /** Folders kept in memory: the data is thrown away. */
  readonly tmpfs?: ReadonlyArray<string>;
  /** Extra arguments for the server. */
  readonly args?: ReadonlyArray<string>;
  /** Connection string for Prisma, given the port on this machine. */
  readonly url: (port: number) => string;
}

const waitUntilReady = async (container: string, server: DatabaseServer) => {
  const deadline = Date.now() + 90_000;
  for (;;) {
    try {
      await run("docker", ["exec", container, ...server.ready]);
      return;
    } catch (error) {
      if (Date.now() > deadline) {
        const { stdout, stderr } = await run("docker", ["logs", container]);
        throw new Error(
          `${server.image} is not ready\n${stdout}${stderr}`.slice(-4000),
          { cause: error },
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
};

/**
 * Starts a database server in Docker, on a free local port, and applies the
 * schema of the suite in `dir`. `stop` removes the container.
 */
export const startDatabaseServer = async (
  dir: string,
  server: DatabaseServer,
) => {
  const { stdout } = await run("docker", [
    "run",
    "--detach",
    "--rm",
    "--publish",
    `127.0.0.1::${server.port}`,
    ...Object.entries(server.env).flatMap(([name, value]) => [
      "--env",
      `${name}=${value}`,
    ]),
    ...(server.tmpfs ?? []).flatMap((path) => ["--tmpfs", path]),
    server.image,
    ...(server.args ?? []),
  ]).catch((error: unknown) => {
    throw new Error("This suite needs a running Docker", { cause: error });
  });
  const container = stdout.trim();
  const stop = async () => {
    await run("docker", ["rm", "--force", "--volumes", container]);
  };

  try {
    await waitUntilReady(container, server);
    const mapping = await run("docker", [
      "port",
      container,
      `${server.port}/tcp`,
    ]);
    const url = server.url(Number(mapping.stdout.trim().split(":").at(-1)));
    await run("pnpm", ["exec", "prisma", "db", "push"], {
      cwd: dir,
      env: { ...process.env, DATABASE_URL: url },
    });
    return { url, stop };
  } catch (error) {
    await stop();
    throw error;
  }
};

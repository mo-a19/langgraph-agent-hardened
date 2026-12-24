// A local PostgreSQL without Docker. The data stays in .data/, unless LOCAL_DB_PATH says otherwise.
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

/** Starts the database with the project's migrations applied. No path = in memory. */
export async function startDatabase({ port, path }) {
  const db = new PGlite(path);
  const { rows } = await db.query(`select to_regclass('"Thread"') as found`);
  if (!rows[0].found) {
    for (const entry of readdirSync("prisma/migrations").sort()) {
      if (entry.endsWith(".toml")) continue;
      await db.exec(readFileSync(`prisma/migrations/${entry}/migration.sql`, "utf8"));
    }
  }
  const server = new PGLiteSocketServer({ db, port, host: "127.0.0.1", maxConnections: 20 });
  await server.start();
  return {
    url: `postgresql://postgres:postgres@127.0.0.1:${port}/postgres?pgbouncer=true&connection_limit=1`,
    stop: async () => {
      await server.stop();
      await db.close();
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  mkdirSync(".data", { recursive: true });
  const { url, stop } = await startDatabase({
    port: Number(process.env.LOCAL_DB_PORT ?? 5434),
    path: process.env.LOCAL_DB_PATH ?? ".data/agent",
  });
  console.info(`Ready: DATABASE_URL=${url}`);
  process.on("SIGINT", async () => {
    await stop();
    process.exit(0);
  });
}

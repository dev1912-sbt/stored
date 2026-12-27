import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";

async function main(): Promise<void> {
  const config = loadConfig();
  const app = await buildApp({
    config,
    logger: {
      level: "info",
      redact: {
        paths: ["req.headers.cookie", "req.headers.authorization", 'res.headers["set-cookie"]'],
        censor: "[Redacted]",
      },
    },
  });

  const shutdown = async (): Promise<void> => {
    try {
      await app.close();
      process.exitCode = 0;
    } catch (error) {
      app.log.error(error);
      process.exitCode = 1;
    }
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);

  await app.listen({ port: config.port, host: "0.0.0.0" });
  app.log.info(`stored listening on http://0.0.0.0:${config.port}`);
}

try {
  await main();
} catch (error) {
  console.error("Failed to start stored:", error instanceof Error ? error.message : error);
  process.exit(1);
}

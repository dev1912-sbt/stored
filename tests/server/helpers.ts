import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../../src/server/app.js";
import { loadConfig, type ServerConfig } from "../../src/server/config.js";
import type { Job } from "../../src/shared/jobs.js";

export const MARKER = "<title>stored-test-marker</title>";

export interface TestContext {
  root: string;
  clientDir: string;
  dataDir: string;
  workspaceDir: string;
  config: ServerConfig;
  logs: string[];
  apps: FastifyInstance[];
}

export async function createContext(env: NodeJS.ProcessEnv = {}): Promise<TestContext> {
  const root = await mkdtemp(join(tmpdir(), "stored-a1-"));
  const clientDir = join(root, "client");
  const dataDir = join(root, "data");
  const workspaceDir = join(root, "workspace");
  await mkdir(join(clientDir, "assets"), { recursive: true });
  await mkdir(workspaceDir, { recursive: true });
  await writeFile(
    join(clientDir, "index.html"),
    `<!doctype html><html><head>${MARKER}<link rel="icon" href="./favicon.svg"><script type="module" src="./assets/app.js"></script></head></html>`,
  );
  await writeFile(join(clientDir, "assets", "app.js"), 'console.log("stored-asset");');
  const base = loadConfig({
    PORT: "3000",
    STORED_DATA_DIR: dataDir,
    STORED_WORKSPACE_DIR: workspaceDir,
    ...env,
  });
  const config: ServerConfig = { ...base, clientDir };
  return { root, clientDir, dataDir, workspaceDir, config, logs: [], apps: [] };
}

export async function startApp(
  ctx: TestContext,
  configOverrides: Partial<ServerConfig> = {},
  probe?: (app: FastifyInstance) => void,
): Promise<FastifyInstance> {
  const config: ServerConfig = { ...ctx.config, ...configOverrides };
  const logger = {
    level: "info",
    redact: {
      paths: ["req.headers.cookie", "req.headers.authorization", 'res.headers["set-cookie"]'],
      censor: "[Redacted]",
    },
    stream: {
      write: (line: string) => {
        ctx.logs.push(line);
      },
    },
  };
  const app = await buildApp({ config, logger });
  if (probe) probe(app);
  await app.ready();
  ctx.apps.push(app);
  return app;
}

export async function disposeContext(ctx: TestContext): Promise<void> {
  for (const app of ctx.apps) await app.close();
  await rm(ctx.root, { recursive: true, force: true });
}

export function setCookieValue(headers: Record<string, unknown>): string {
  const raw = headers["set-cookie"];
  const first = Array.isArray(raw) ? raw[0] : typeof raw === "string" ? raw : "";
  return first.split(";", 1)[0] ?? "";
}

export function login(
  app: FastifyInstance,
  password: string,
  headers: Record<string, string> = {},
  prefix = "",
) {
  return app.inject({
    method: "POST",
    url: `${prefix}/api/auth/login`,
    payload: { password },
    headers,
  });
}

/** Login with the starting password and complete the forced first-run change. */
export async function fullSessionCookie(
  app: FastifyInstance,
  startingPassword: string,
  newPassword = "session-new-password-1",
  prefix = "",
): Promise<string> {
  const auth = await login(app, startingPassword, {}, prefix);
  if (auth.statusCode !== 200) throw new Error(`login failed: ${auth.statusCode}`);
  const cookie = setCookieValue(auth.headers);
  const changed = await app.inject({
    method: "POST",
    url: `${prefix}/api/auth/change-password`,
    payload: { newPassword },
    headers: { cookie },
  });
  if (changed.statusCode !== 204) throw new Error(`change-password failed: ${changed.statusCode}`);
  return setCookieValue(changed.headers);
}

/** Poll GET /api/jobs every 20 ms up to 5 s until the job satisfies predicate. */
export async function waitForJob(
  app: FastifyInstance,
  cookie: string,
  id: string,
  predicate: (job: Job) => boolean = (job) =>
    job.state === "done" || job.state === "failed" || job.state === "interrupted",
): Promise<Job> {
  const deadline = Date.now() + 5000;
  for (;;) {
    const res = await app.inject({ method: "GET", url: "/api/jobs", headers: { cookie } });
    if (res.statusCode === 200) {
      const job = (res.json().jobs as Job[]).find((entry) => entry.id === id);
      if (job !== undefined && predicate(job)) return job;
    }
    if (Date.now() >= deadline) throw new Error(`Timed out waiting for job ${id}`);
    await new Promise((done) => setTimeout(done, 20));
  }
}

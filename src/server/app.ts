import { createReadStream, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import fastifyCookie from "@fastify/cookie";
import fastifyMultipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import { ERROR_CODES } from "../shared/routes.js";
import { registerAuthRoutes } from "./auth/routes.js";
import { AuthService } from "./auth/service.js";
import type { ServerConfig } from "./config.js";
import { StoredDb } from "./db.js";
import { ERROR_CODE_BY_STATUS, ERROR_MESSAGE_BY_STATUS, errorBody } from "./errors.js";
import { EventHub } from "./events.js";
import { JobService } from "./jobs.js";
import { MutationQueue, Mutations } from "./mutations.js";
import { registerEventRoutes } from "./routes/events.js";
import { registerFileRoutes } from "./routes/files.js";
import { registerMutationRoutes } from "./routes/mutations.js";
import { registerShareRoutes } from "./routes/shares.js";
import { registerUploadRoutes } from "./routes/uploads.js";
import { ShareService } from "./shares.js";
import { UploadService } from "./uploads.js";
import { Workspace } from "./workspace.js";

export interface BuildAppOptions {
  config: ServerConfig;
  logger?: FastifyServerOptions["logger"];
}

function isApiPath(url: string): boolean {
  const pathname = url.split("?", 1)[0] ?? "";
  return pathname === "/api" || pathname.startsWith("/api/");
}

function acceptsHtml(accept: string | undefined): boolean {
  return typeof accept === "string" && accept.toLowerCase().includes("text/html");
}

export function rewriteRequestUrl(url: string, basePath: string): string {
  if (basePath === "") return url;
  const queryIndex = url.indexOf("?");
  const pathname = queryIndex === -1 ? url : url.slice(0, queryIndex);
  const query = queryIndex === -1 ? "" : url.slice(queryIndex);
  if (pathname === basePath) return `/${query}`;
  if (pathname.startsWith(`${basePath}/`)) return pathname.slice(basePath.length) + query;
  return url;
}

export function injectIndexHtml(html: string, basePath: string, publicUrl: string | null): string {
  const baseTag = `<base href="${basePath === "" ? "/" : `${basePath}/`}">`;
  const json = JSON.stringify({ basePath, publicUrl }).replace(/</g, "\\u003c");
  const configTag = `<script id="stored-config" type="application/json">${json}</script>`;
  const withBase = html.replace(/<head[^>]*>/i, (match) => `${match}\n    ${baseTag}`);
  const moduleScript = /<script\b[^>]*\btype\s*=\s*["']?module["']?[^>]*>/i;
  if (moduleScript.test(withBase)) {
    return withBase.replace(moduleScript, (match) => `${configTag}\n    ${match}`);
  }
  return withBase.replace(/<\/head>/i, (match) => `    ${configTag}\n  ${match}`);
}

function errorDetails(error: unknown): { statusCode?: number; message: string } {
  if (error instanceof Error) {
    const statusCode =
      "statusCode" in error && typeof error.statusCode === "number" ? error.statusCode : undefined;
    return { statusCode, message: error.message };
  }
  return { message: "Internal server error." };
}

export async function buildApp({
  config,
  logger = false,
}: BuildAppOptions): Promise<FastifyInstance> {
  const basePath = config.basePath;
  const app = Fastify({
    logger,
    trustProxy: config.trustProxy,
    rewriteUrl: (req) => rewriteRequestUrl(req.url ?? "", basePath),
  });
  const assetsDir = join(config.clientDir, "assets");
  const indexPath = join(config.clientDir, "index.html");
  const faviconPath = join(config.clientDir, "favicon.svg");
  const indexHtml = existsSync(indexPath)
    ? injectIndexHtml(readFileSync(indexPath, "utf8"), basePath, config.publicUrl)
    : null;

  if (basePath !== "") {
    app.addHook("onRequest", async (request, reply) => {
      const pathname = request.originalUrl.split("?", 1)[0] ?? "";
      if (pathname === basePath || pathname.startsWith(`${basePath}/`) || pathname === "/healthz") {
        return;
      }
      return reply.code(404).type("text/plain; charset=utf-8").send("Not found");
    });
  }

  app.addHook("onSend", async (_request, reply, payload) => {
    reply.header("X-Content-Type-Options", "nosniff");
    return payload;
  });

  app.setErrorHandler((error: unknown, request, reply) => {
    const { statusCode, message } = errorDetails(error);
    const status =
      statusCode !== undefined && statusCode >= 400 && statusCode <= 599 ? statusCode : 500;
    if (status >= 500) request.log.error(error);
    if (isApiPath(request.url)) {
      return reply
        .code(status)
        .send(
          status === 500
            ? errorBody(ERROR_CODES.internal, "Internal server error.")
            : errorBody(
                ERROR_CODE_BY_STATUS[status] ?? ERROR_CODES.internal,
                ERROR_MESSAGE_BY_STATUS[status] ?? message,
              ),
        );
    }
    return reply
      .code(status)
      .type("text/plain; charset=utf-8")
      .send(status === 500 ? "Internal server error." : message);
  });

  app.setNotFoundHandler((request, reply) => {
    const pathname = request.url.split("?", 1)[0] ?? "";
    if (isApiPath(request.url)) {
      return reply.code(404).send(errorBody(ERROR_CODES.notFound, "Not found."));
    }
    if (pathname === "/s" || pathname.startsWith("/s/") || pathname.startsWith("/assets/")) {
      return reply.code(404).type("text/plain; charset=utf-8").send("Not found");
    }
    if (
      (request.method === "GET" || request.method === "HEAD") &&
      acceptsHtml(request.headers.accept) &&
      pathname !== "/healthz" &&
      indexHtml !== null
    ) {
      const response = reply
        .code(200)
        .type("text/html; charset=utf-8")
        .header("Cache-Control", "no-cache");
      return request.method === "HEAD" ? response.send("") : response.send(indexHtml);
    }
    return reply.code(404).type("text/plain; charset=utf-8").send("Not found");
  });

  await app.register(fastifyCookie);
  await app.register(fastifyMultipart, { defCharset: "utf8", throwFileSizeLimit: false });
  const db = new StoredDb(config.dataDir);
  const auth = new AuthService(db, config);
  try {
    auth.bootstrap(app.log);
  } catch (error) {
    auth.dispose();
    db.close();
    throw error;
  }
  auth.installGuard(app);
  registerAuthRoutes(app, auth);
  const workspace = new Workspace(config.workspaceDir);
  const shares = new ShareService(db, config);
  registerFileRoutes(app, workspace, shares);
  registerShareRoutes(app, workspace, shares);
  const events = new EventHub();
  const queue = new MutationQueue();
  const mutations = new Mutations(workspace, shares, queue);
  const jobs = new JobService({ db, workspace, mutations, events });
  await jobs.recover();
  registerMutationRoutes(app, { workspace, shares, mutations, jobs, events });
  const uploads = new UploadService({
    workspace,
    mutations,
    events,
    maxUploadBytes: config.maxUploadBytes,
  });
  registerUploadRoutes(app, { workspace, uploads });
  registerEventRoutes(app, jobs, events);
  // Hijacked SSE replies are in-flight requests; close them in preClose before server.close() drains.
  app.addHook("preClose", async () => {
    await jobs.dispose();
    events.closeAll();
  });
  app.addHook("onClose", () => {
    auth.dispose();
    db.close();
  });

  if (indexHtml === null) {
    app.log.warn(`index.html not found in ${config.clientDir}; SPA fallback will return 404.`);
  }

  if (existsSync(assetsDir)) {
    await app.register(fastifyStatic, {
      root: assetsDir,
      prefix: "/assets/",
      index: false,
      cacheControl: false,
      setHeaders(reply) {
        reply.header("Cache-Control", "public, max-age=31536000, immutable");
      },
    });
  }

  app.get("/favicon.svg", async (_request, reply) => {
    if (!existsSync(faviconPath)) {
      return reply.code(404).type("text/plain; charset=utf-8").send("Not found");
    }
    return reply
      .type("image/svg+xml")
      .header("Cache-Control", "public, max-age=3600")
      .send(createReadStream(faviconPath));
  });

  app.get(
    "/healthz",
    {
      schema: {
        response: {
          200: {
            type: "object",
            properties: { ok: { type: "boolean" } },
            required: ["ok"],
          },
        },
      },
    },
    async () => ({ ok: true }),
  );

  return app;
}

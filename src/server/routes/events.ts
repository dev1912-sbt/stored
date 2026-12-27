import type { FastifyInstance } from "fastify";
import { errorBodySchema } from "../errors.js";
import type { EventHub, SseWriter } from "../events.js";
import type { JobService } from "../jobs.js";

export interface EventRouteOptions {
  heartbeatMs?: number;
}

const DEFAULT_HEARTBEAT_MS = 20_000;

export function registerEventRoutes(
  app: FastifyInstance,
  jobs: JobService,
  events: EventHub,
  options: EventRouteOptions = {},
): void {
  const heartbeatMs = options.heartbeatMs ?? DEFAULT_HEARTBEAT_MS;

  app.get(
    "/api/events",
    {
      schema: {
        response: { 401: errorBodySchema },
      },
    },
    async (request, reply) => {
      reply.hijack();
      const raw = reply.raw;
      raw.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Accel-Buffering": "no",
        Connection: "keep-alive",
        "X-Content-Type-Options": "nosniff",
      });

      const isOpen = () => !raw.writableEnded && !raw.destroyed;
      const writer: SseWriter = {
        write(chunk) {
          if (isOpen()) raw.write(chunk);
        },
        end() {
          if (isOpen()) raw.end();
        },
      };
      const unsubscribe = events.subscribe(writer);
      const heartbeat = setInterval(() => writer.write(": ping\n\n"), heartbeatMs);
      heartbeat.unref();

      let cleaned = false;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        clearInterval(heartbeat);
        unsubscribe();
      };
      request.raw.on("close", cleanup);
      request.raw.on("error", cleanup);
      reply.raw.on("close", cleanup);
      reply.raw.on("error", cleanup);

      writer.write(`event: hello\ndata: ${JSON.stringify({ jobs: jobs.list() })}\n\n`);
    },
  );
}

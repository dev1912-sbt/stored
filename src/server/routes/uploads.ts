import type { FastifyInstance } from "fastify";
import { errorBodySchema, sendApiError, sendRouteError } from "../errors.js";
import { mapUploadError, type UploadService } from "../uploads.js";
import type { Workspace } from "../workspace.js";

export interface UploadRouteDeps {
  workspace: Workspace;
  uploads: UploadService;
}

const entryResponseSchema = {
  type: "object",
  properties: {
    entry: {
      type: "object",
      properties: {
        name: { type: "string" },
        path: { type: "string" },
        kind: { type: "string", enum: ["file", "dir", "symlink", "other"] },
        size: { type: ["integer", "null"] },
        modifiedAt: { type: ["integer", "null"] },
        share: {
          anyOf: [
            { type: "null" },
            {
              type: "object",
              properties: { url: { type: "string" } },
              required: ["url"],
            },
          ],
        },
      },
      required: ["name", "path", "kind", "size", "modifiedAt", "share"],
    },
  },
  required: ["entry"],
} as const;

const errorResponses = {
  400: errorBodySchema,
  401: errorBodySchema,
  403: errorBodySchema,
  404: errorBodySchema,
  413: errorBodySchema,
  507: errorBodySchema,
};

export function registerUploadRoutes(app: FastifyInstance, deps: UploadRouteDeps): void {
  const { workspace, uploads } = deps;

  app.post<{ Querystring: { path?: string } }>(
    "/api/uploads",
    {
      schema: {
        querystring: {
          type: "object",
          properties: { path: { type: "string", maxLength: 4096 } },
          additionalProperties: false,
        },
        response: { 201: entryResponseSchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      try {
        const destSegments = workspace.parseSegments(request.query.path, { allowRoot: true });
        await workspace.resolveDir(destSegments);
        const entry = await uploads.receive(request, destSegments);
        return reply.code(201).send({ entry });
      } catch (error) {
        const sent = sendRouteError(reply, error);
        if (sent !== null) return sent;
        const mapped = mapUploadError(error);
        if (mapped !== null) {
          if (reply.raw.destroyed || !reply.raw.writable) return reply;
          if (mapped.statusCode === 413) reply.header("Connection", "close");
          return sendApiError(reply, mapped.statusCode, mapped.code, mapped.message);
        }
        throw error;
      }
    },
  );
}

import type { FastifyInstance } from "fastify";
import type { FileListing } from "../../shared/files.js";
import { isInlineAllowed } from "../../shared/media.js";
import { ERROR_CODES } from "../../shared/routes.js";
import { errorBody, errorBodySchema } from "../errors.js";
import { sendRawFile } from "../raw.js";
import { requestOrigin, type ShareService, shareUrl } from "../shares.js";
import type { Workspace } from "../workspace.js";

interface ContentQuery {
  path: string;
  disposition?: "inline" | "attachment";
}

const fileListingSchema = {
  type: "object",
  properties: {
    path: { type: "string" },
    parent: { type: ["string", "null"] },
    entries: {
      type: "array",
      items: {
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
  },
  required: ["path", "parent", "entries"],
} as const;

const errorResponses = {
  400: errorBodySchema,
  401: errorBodySchema,
  403: errorBodySchema,
  404: errorBodySchema,
};

export function registerFileRoutes(
  app: FastifyInstance,
  workspace: Workspace,
  shares: ShareService,
): void {
  app.get<{ Querystring: { path?: string } }>(
    "/api/files",
    {
      schema: {
        querystring: {
          type: "object",
          properties: { path: { type: "string", maxLength: 4096 } },
          additionalProperties: false,
        },
        response: { 200: fileListingSchema, ...errorResponses },
      },
    },
    async (request): Promise<FileListing> => {
      const segments = workspace.parseSegments(request.query.path, { allowRoot: true });
      const listing = await workspace.list(segments);
      const tokens = shares.tokensByPath();
      if (tokens.size > 0) {
        const base = shares.baseUrl(requestOrigin(request));
        for (const entry of listing.entries) {
          if (entry.kind !== "file") continue;
          const token = tokens.get(entry.path);
          if (token !== undefined) entry.share = { url: shareUrl(base, token, entry.name) };
        }
      }
      return listing;
    },
  );

  app.route<{ Querystring: ContentQuery }>({
    method: ["GET", "HEAD"],
    url: "/api/files/content",
    schema: {
      querystring: {
        type: "object",
        properties: {
          path: { type: "string", minLength: 1, maxLength: 4096 },
          disposition: {
            type: "string",
            enum: ["inline", "attachment"],
            default: "attachment",
          },
        },
        required: ["path"],
        additionalProperties: false,
      },
    },
    handler: async (request, reply) => {
      const segments = workspace.parseSegments(request.query.path, { allowRoot: false });
      const file = await workspace.openFile(segments);
      const disposition = request.query.disposition ?? "attachment";
      if (disposition === "inline" && !isInlineAllowed(file.name)) {
        await file.handle.close().catch(() => {});
        return reply
          .code(415)
          .send(errorBody(ERROR_CODES.unsupportedMediaType, "Unsupported media type."));
      }
      return sendRawFile(request, reply, file, { disposition });
    },
  });
}

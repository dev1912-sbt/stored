import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { isInlineAllowed } from "../../shared/media.js";
import { ERROR_CODES } from "../../shared/routes.js";
import { errorBody, errorBodySchema } from "../errors.js";
import { sendRawFile } from "../raw.js";
import { isValidToken, requestOrigin, type ShareService, shareUrl } from "../shares.js";
import { type OpenedFile, type Workspace, WorkspaceError } from "../workspace.js";

interface ShareBody {
  path: string;
}

interface ShareQuery {
  path: string;
}

interface TokenParams {
  token: string;
}

const shareResponseSchema = {
  type: "object",
  properties: {
    share: { type: "object", properties: { url: { type: "string" } }, required: ["url"] },
  },
  required: ["share"],
} as const;

const errorResponses = {
  400: errorBodySchema,
  401: errorBodySchema,
  403: errorBodySchema,
  404: errorBodySchema,
};

function plainNotFound(reply: FastifyReply): FastifyReply {
  return reply.code(404).type("text/plain; charset=utf-8").send("Not found");
}

export function registerShareRoutes(
  app: FastifyInstance,
  workspace: Workspace,
  shares: ShareService,
): void {
  app.post<{ Body: ShareBody }>(
    "/api/shares",
    {
      schema: {
        body: {
          type: "object",
          properties: { path: { type: "string", minLength: 1, maxLength: 4096 } },
          required: ["path"],
          additionalProperties: false,
        },
        response: { 200: shareResponseSchema, 201: shareResponseSchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      const segments = workspace.parseSegments(request.body.path, { allowRoot: false });
      const kind = await workspace.statKind(segments);
      if (kind !== "file") {
        return reply.code(400).send(errorBody(ERROR_CODES.badRequest, "Only files can be shared."));
      }
      const { token, created } = shares.ensureShare(segments.join("/"));
      const url = shareUrl(
        shares.baseUrl(requestOrigin(request)),
        token,
        segments[segments.length - 1] ?? "",
      );
      return reply.code(created ? 201 : 200).send({ share: { url } });
    },
  );

  app.delete<{ Querystring: ShareQuery }>(
    "/api/shares",
    {
      schema: {
        querystring: {
          type: "object",
          properties: { path: { type: "string", minLength: 1, maxLength: 4096 } },
          required: ["path"],
          additionalProperties: false,
        },
        response: {
          204: { type: "null" },
          400: errorBodySchema,
          401: errorBodySchema,
          403: errorBodySchema,
        },
      },
    },
    async (request, reply) => {
      const segments = workspace.parseSegments(request.query.path, { allowRoot: false });
      shares.removeShare(segments.join("/"));
      return reply.code(204).send();
    },
  );

  const serveShare = async (
    request: FastifyRequest<{ Params: TokenParams }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const { token } = request.params;
    if (!isValidToken(token)) {
      plainNotFound(reply);
      return;
    }
    const row = shares.findByToken(token);
    if (row === null) {
      plainNotFound(reply);
      return;
    }
    let file: OpenedFile;
    try {
      const segments = workspace.parseSegments(row.path, { allowRoot: false });
      file = await workspace.openFile(segments);
    } catch (error) {
      if (error instanceof WorkspaceError) {
        plainNotFound(reply);
        return;
      }
      throw error;
    }
    await sendRawFile(request, reply, file, {
      disposition: isInlineAllowed(file.name) ? "inline" : "attachment",
    });
  };

  const publicRoute = { method: ["GET", "HEAD"], logLevel: "warn" as const };
  app.route<{ Params: TokenParams }>({ ...publicRoute, url: "/s/:token", handler: serveShare });
  app.route<{ Params: TokenParams }>({
    ...publicRoute,
    url: "/s/:token/:slug",
    handler: serveShare,
  });

  app.route({
    method: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    url: "/s/*",
    logLevel: "warn",
    handler: async (_request, reply) => {
      plainNotFound(reply);
    },
  });
}

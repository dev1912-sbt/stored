import type { FastifyInstance, FastifyReply } from "fastify";
import type { FileEntry } from "../../shared/files.js";
import { errorBodySchema, sendRouteError } from "../errors.js";
import type { EventHub } from "../events.js";
import type { JobService } from "../jobs.js";
import { type Mutations, resolveEntryAbs } from "../mutations.js";
import { requestOrigin, type ShareService, shareUrl } from "../shares.js";
import { type Workspace, WorkspaceError } from "../workspace.js";

export interface MutationRouteDeps {
  workspace: Workspace;
  shares: ShareService;
  mutations: Mutations;
  jobs: JobService;
  events: EventHub;
}

interface FolderBody {
  path: string;
  name: string;
}

interface RenameBody {
  path: string;
  newName: string;
}

interface CopyMoveBody {
  path: string;
  destination: string;
}

interface DeleteBody {
  path: string;
}

const entrySchema = {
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
} as const;

const jobSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    type: { type: "string", enum: ["copy", "move", "delete"] },
    path: { type: "string" },
    destination: { type: ["string", "null"] },
    state: { type: "string", enum: ["queued", "running", "done", "failed", "interrupted"] },
    bytesTotal: { type: "integer" },
    bytesDone: { type: "integer" },
    error: { type: ["string", "null"] },
    createdAt: { type: "integer" },
    startedAt: { type: ["integer", "null"] },
    finishedAt: { type: ["integer", "null"] },
  },
  required: [
    "id",
    "type",
    "path",
    "destination",
    "state",
    "bytesTotal",
    "bytesDone",
    "error",
    "createdAt",
    "startedAt",
    "finishedAt",
  ],
} as const;

const entryResponseSchema = {
  type: "object",
  properties: { entry: entrySchema },
  required: ["entry"],
} as const;

const jobResponseSchema = {
  type: "object",
  properties: { job: jobSchema },
  required: ["job"],
} as const;

const errorResponses = {
  400: errorBodySchema,
  401: errorBodySchema,
  403: errorBodySchema,
  404: errorBodySchema,
  409: errorBodySchema,
};

function routeFailure(reply: FastifyReply, error: unknown): FastifyReply {
  const sent = sendRouteError(reply, error);
  if (sent !== null) return sent;
  throw error;
}

function isInside(parent: readonly string[], candidate: readonly string[]): boolean {
  return (
    candidate.length >= parent.length &&
    parent.every((segment, index) => candidate[index] === segment)
  );
}

export function registerMutationRoutes(app: FastifyInstance, deps: MutationRouteDeps): void {
  const { workspace, shares, mutations, jobs, events } = deps;

  app.post<{ Body: FolderBody }>(
    "/api/folders",
    {
      schema: {
        body: {
          type: "object",
          properties: {
            path: { type: "string", maxLength: 4096 },
            name: { type: "string" },
          },
          required: ["path", "name"],
          additionalProperties: false,
        },
        response: { 201: entryResponseSchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      try {
        const parent = workspace.parseSegments(request.body.path, { allowRoot: true });
        const entry: FileEntry = await mutations.createFolder(parent, request.body.name);
        events.broadcast("files-changed", { path: parent.join("/") });
        return reply.code(201).send({ entry });
      } catch (error) {
        return routeFailure(reply, error);
      }
    },
  );

  app.post<{ Body: RenameBody }>(
    "/api/files/rename",
    {
      schema: {
        body: {
          type: "object",
          properties: {
            path: { type: "string", minLength: 1, maxLength: 4096 },
            newName: { type: "string" },
          },
          required: ["path", "newName"],
          additionalProperties: false,
        },
        response: { 200: entryResponseSchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      try {
        const segments = workspace.parseSegments(request.body.path, { allowRoot: false });
        const entry = await mutations.renameEntry(segments, request.body.newName);
        const token = entry.kind === "file" ? shares.findByPath(entry.path) : null;
        if (token !== null) {
          entry.share = {
            url: shareUrl(shares.baseUrl(requestOrigin(request)), token, entry.name),
          };
        }
        events.broadcast("files-changed", { path: segments.slice(0, -1).join("/") });
        return reply.code(200).send({ entry });
      } catch (error) {
        return routeFailure(reply, error);
      }
    },
  );

  const registerCopyMove = (type: "copy" | "move") => {
    app.post<{ Body: CopyMoveBody }>(
      `/api/files/${type}`,
      {
        schema: {
          body: {
            type: "object",
            properties: {
              path: { type: "string", minLength: 1, maxLength: 4096 },
              destination: { type: "string", maxLength: 4096 },
            },
            required: ["path", "destination"],
            additionalProperties: false,
          },
          response: { 202: jobResponseSchema, ...errorResponses },
        },
      },
      async (request, reply) => {
        try {
          const src = workspace.parseSegments(request.body.path, { allowRoot: false });
          const source = await resolveEntryAbs(workspace, src);
          const dest = workspace.parseSegments(request.body.destination, { allowRoot: true });
          if (source.stat.isDirectory() && isInside(src, dest)) {
            throw new WorkspaceError(400, `You can't ${type} a folder into itself.`, "bad_request");
          }
          await workspace.resolveDir(dest);
          if (type === "move" && dest.join("/") === src.slice(0, -1).join("/")) {
            throw new WorkspaceError(400, "That item is already in that folder.", "bad_request");
          }
          const job = jobs.enqueue(type, src.join("/"), dest.join("/"));
          return reply.code(202).send({ job });
        } catch (error) {
          return routeFailure(reply, error);
        }
      },
    );
  };
  registerCopyMove("copy");
  registerCopyMove("move");

  app.post<{ Body: DeleteBody }>(
    "/api/files/delete",
    {
      schema: {
        body: {
          type: "object",
          properties: { path: { type: "string", minLength: 1, maxLength: 4096 } },
          required: ["path"],
          additionalProperties: false,
        },
        response: { 202: jobResponseSchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      try {
        const src = workspace.parseSegments(request.body.path, { allowRoot: false });
        await resolveEntryAbs(workspace, src);
        const job = jobs.enqueue("delete", src.join("/"), null);
        return reply.code(202).send({ job });
      } catch (error) {
        return routeFailure(reply, error);
      }
    },
  );

  app.get(
    "/api/jobs",
    {
      schema: {
        response: {
          200: {
            type: "object",
            properties: { jobs: { type: "array", items: jobSchema } },
            required: ["jobs"],
          },
          ...errorResponses,
        },
      },
    },
    async () => ({ jobs: jobs.list() }),
  );
}

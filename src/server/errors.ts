import type { FastifyReply } from "fastify";
import { ERROR_CODES, type ErrorCode } from "../shared/routes.js";
import { WorkspaceError } from "./workspace.js";

export const errorBodySchema = {
  type: "object",
  properties: {
    error: {
      type: "object",
      properties: {
        code: { type: "string" },
        message: { type: "string" },
      },
      required: ["code", "message"],
    },
  },
  required: ["error"],
};

export function errorBody(code: ErrorCode, message: string) {
  return { error: { code, message } };
}

export function sendApiError(
  reply: FastifyReply,
  status: number,
  code: ErrorCode,
  message: string,
): FastifyReply {
  return reply.code(status).send(errorBody(code, message));
}

/** Send a WorkspaceError with its own specific message; null for unexpected errors. */
export function sendRouteError(reply: FastifyReply, error: unknown): FastifyReply | null {
  if (!(error instanceof WorkspaceError)) return null;
  return sendApiError(
    reply,
    error.statusCode,
    ERROR_CODE_BY_STATUS[error.statusCode] ?? ERROR_CODES.badRequest,
    error.message,
  );
}

export const ERROR_CODE_BY_STATUS: Record<number, ErrorCode> = {
  400: ERROR_CODES.badRequest,
  401: ERROR_CODES.unauthorized,
  403: ERROR_CODES.forbidden,
  404: ERROR_CODES.notFound,
  409: ERROR_CODES.conflict,
  413: ERROR_CODES.payloadTooLarge,
  507: ERROR_CODES.diskFull,
  415: ERROR_CODES.unsupportedMediaType,
  429: ERROR_CODES.rateLimited,
};

export const ERROR_MESSAGE_BY_STATUS: Record<number, string> = {
  400: "Bad request.",
  401: "Authentication required.",
  403: "Forbidden.",
  404: "Not found.",
  409: "Conflict.",
  413: "Payload too large.",
  507: "Not enough disk space.",
  415: "Unsupported media type.",
  429: "Too many requests.",
};

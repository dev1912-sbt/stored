import type { FastifyInstance } from "fastify";
import { errorBodySchema } from "../errors.js";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "./password.js";
import type { AuthService, ChangePasswordBody, LoginBody } from "./service.js";

const sessionResponse = {
  type: "object",
  properties: { mustChangePassword: { type: "boolean" } },
  required: ["mustChangePassword"],
};

const noContentResponse = { type: "null" };

export function registerAuthRoutes(app: FastifyInstance, auth: AuthService): void {
  app.post<{ Body: LoginBody }>(
    "/api/auth/login",
    {
      schema: {
        body: {
          type: "object",
          properties: { password: { type: "string", minLength: 1, maxLength: 1024 } },
          required: ["password"],
          additionalProperties: false,
        },
        response: {
          200: sessionResponse,
          400: errorBodySchema,
          401: errorBodySchema,
          403: errorBodySchema,
          429: errorBodySchema,
        },
      },
    },
    (request, reply) => auth.login(request, reply),
  );

  app.get(
    "/api/auth/me",
    {
      schema: {
        response: {
          200: sessionResponse,
          401: errorBodySchema,
          403: errorBodySchema,
        },
      },
    },
    (request, reply) => auth.me(request, reply),
  );

  app.post(
    "/api/auth/logout",
    {
      schema: {
        response: {
          204: noContentResponse,
          401: errorBodySchema,
          403: errorBodySchema,
        },
      },
    },
    (request, reply) => auth.logout(request, reply),
  );

  app.post<{ Body: ChangePasswordBody }>(
    "/api/auth/change-password",
    {
      schema: {
        body: {
          type: "object",
          properties: {
            currentPassword: { type: "string", maxLength: 1024 },
            newPassword: {
              type: "string",
              minLength: MIN_PASSWORD_LENGTH,
              maxLength: MAX_PASSWORD_LENGTH,
            },
          },
          required: ["newPassword"],
          additionalProperties: false,
        },
        response: {
          204: noContentResponse,
          400: errorBodySchema,
          401: errorBodySchema,
          403: errorBodySchema,
        },
      },
    },
    (request, reply) => auth.changePassword(request, reply),
  );
}

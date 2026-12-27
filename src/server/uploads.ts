import { randomUUID } from "node:crypto";
import { type FileHandle, mkdir, open, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Readable } from "node:stream";
import type { FastifyRequest } from "fastify";
import type { FileEntry } from "../shared/files.js";
import { ERROR_CODES, type ErrorCode } from "../shared/routes.js";
import type { EventHub } from "./events.js";
import { type Mutations, resolveEntryAbs, validateEntryName } from "./mutations.js";
import type { Workspace } from "./workspace.js";

export interface UploadDeps {
  workspace: Workspace;
  mutations: Mutations;
  events: EventHub;
  maxUploadBytes: number | null;
}

export class UploadError extends Error {
  constructor(
    readonly statusCode: 400 | 413 | 507,
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "UploadError";
  }
}

function fsCode(error: unknown): string | undefined {
  return error instanceof Error && "code" in error && typeof error.code === "string"
    ? error.code
    : undefined;
}

function tooLarge(): UploadError {
  return new UploadError(
    413,
    ERROR_CODES.payloadTooLarge,
    "This file is larger than the upload limit.",
  );
}

function incomplete(): UploadError {
  return new UploadError(400, ERROR_CODES.badRequest, "The upload ended before it finished.");
}

/** Map multipart/ENOSPC failures to the upload API's plain error responses. */
export function mapUploadError(error: unknown): UploadError | null {
  if (error instanceof UploadError) return error;
  const code = fsCode(error);
  switch (code) {
    case "ENOSPC":
      return new UploadError(507, ERROR_CODES.diskFull, "Not enough disk space.");
    case "FST_INVALID_MULTIPART_CONTENT_TYPE":
      return new UploadError(400, ERROR_CODES.badRequest, "Send the file as multipart form data.");
    case "FST_REQ_FILE_TOO_LARGE":
      return tooLarge();
    case "FST_FILES_LIMIT":
      return new UploadError(400, ERROR_CODES.badRequest, "Send one file per request.");
    case "FST_PARTS_LIMIT":
    case "FST_FIELDS_LIMIT":
      return new UploadError(400, ERROR_CODES.badRequest, "The upload request has too many parts.");
    case "FST_MP_PREMATURE_CLOSE":
      return incomplete();
    default:
      return null;
  }
}

async function drain(stream: Readable): Promise<void> {
  for await (const _chunk of stream) {
    // Consume the part so the multipart parser can finish cleanly.
  }
}

export class UploadService {
  constructor(private readonly deps: UploadDeps) {}

  /** Stream one multipart `file` part into staging and commit it through the mutation queue. */
  async receive(request: FastifyRequest, destSegments: readonly string[]): Promise<FileEntry> {
    const { workspace, mutations, events, maxUploadBytes } = this.deps;
    const tmpDir = join(workspace.root, ".stored", "tmp");
    let tempAbs: string | null = null;
    let handle: FileHandle | null = null;
    let desiredName: string | null = null;

    try {
      await mkdir(tmpDir, { recursive: true });
      const parts = request.parts({
        defCharset: "utf8",
        preservePath: true,
        limits: {
          fileSize: maxUploadBytes ?? Number.POSITIVE_INFINITY,
          files: 2,
          parts: 4,
          fieldNameSize: 100,
        },
      });

      let fileParts = 0;
      for await (const part of parts) {
        if (part.type === "field") continue;
        fileParts += 1;
        if (part.fieldname !== "file" || fileParts > 1) {
          await drain(part.file);
          throw new UploadError(
            400,
            ERROR_CODES.badRequest,
            part.fieldname !== "file" && fileParts === 1
              ? 'Send the file in a field named "file".'
              : "Send one file per request.",
          );
        }

        const rawName = typeof part.filename === "string" ? part.filename : "";
        const name = rawName.normalize("NFC");
        if (name === "") {
          await drain(part.file);
          throw new UploadError(400, ERROR_CODES.badRequest, "Choose a file to upload.");
        }
        try {
          validateEntryName(name, { atRoot: destSegments.length === 0 });
        } catch (error) {
          await drain(part.file).catch(() => {});
          throw error;
        }

        tempAbs = join(tmpDir, `${randomUUID()}.upload`);
        handle = await open(tempAbs, "wx", 0o600);
        let received = 0;
        for await (const chunk of part.file) {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          if (maxUploadBytes !== null && received + buf.length > maxUploadBytes) {
            part.file.destroy();
            throw tooLarge();
          }
          let offset = 0;
          while (offset < buf.length) {
            const { bytesWritten } = await handle.write(buf, offset, buf.length - offset);
            offset += bytesWritten;
          }
          received += buf.length;
        }
        if (part.file.truncated) throw tooLarge();
        await handle.sync();
        await handle.close();
        handle = null;
        desiredName = name;
      }

      if (desiredName === null || tempAbs === null) {
        throw new UploadError(400, ERROR_CODES.badRequest, "Choose a file to upload.");
      }
      if (request.raw.aborted || request.raw.complete === false) throw incomplete();

      const finalRel = await mutations.commitStagedFile(tempAbs, destSegments, desiredName);
      tempAbs = null;
      const final = await resolveEntryAbs(workspace, finalRel.split("/"));
      const entry: FileEntry = {
        name: final.name,
        path: final.rel,
        kind: "file",
        size: final.stat.size,
        modifiedAt: Math.trunc(final.stat.mtimeMs),
        share: null,
      };
      events.broadcast("files-changed", { path: destSegments.join("/") });
      return entry;
    } catch (error) {
      if (handle !== null) await handle.close().catch(() => {});
      if (tempAbs !== null) await rm(tempAbs, { force: true }).catch(() => {});
      throw mapUploadError(error) ?? error;
    }
  }
}

import type { FileEntry } from "../shared/files";
import { ERROR_CODES } from "../shared/routes";
import { withBase } from "./basePath";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export interface ApiFetchOptions {
  method?: string;
  body?: unknown;
  skipUnauthorizedHandler?: boolean;
}

let unauthorizedHandler: (() => void) | null = null;

/** Called on any non-skipped 401 (e.g. an expired session); the app drops to anonymous. */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export function notifyUnauthorized(): void {
  unauthorizedHandler?.();
}

const NETWORK_MESSAGE = "Couldn't reach the server. Check that it is running, then try again.";

async function readBody(response: Response): Promise<{ parsed: boolean; value: unknown }> {
  const text = await response.text();
  if (text === "") return { parsed: true, value: undefined };
  try {
    return { parsed: true, value: JSON.parse(text) as unknown };
  } catch {
    return { parsed: false, value: undefined };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  let body: string | undefined;
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(withBase(path), {
      method: options.method ?? "GET",
      credentials: "same-origin",
      headers,
      body,
    });
  } catch {
    throw new ApiError(
      "Couldn't reach the server. Check that it is running, then try again.",
      0,
      "network",
    );
  }

  if (!response.ok) {
    const { value: payload } = await readBody(response);
    const error = isRecord(payload) && isRecord(payload.error) ? payload.error : {};
    const code =
      typeof error.code === "string" && error.code !== "" ? error.code : ERROR_CODES.internal;
    const message =
      typeof error.message === "string" && error.message !== ""
        ? error.message
        : `Request failed (${response.status}).`;
    if (response.status === 401 && !options.skipUnauthorizedHandler) {
      unauthorizedHandler?.();
    }
    throw new ApiError(message, response.status, code);
  }

  const result = await readBody(response);
  if (!result.parsed) {
    throw new ApiError(
      "Unexpected response from the server.",
      response.status,
      ERROR_CODES.internal,
    );
  }
  return result.value as T;
}

export interface UploadFileOptions {
  onProgress?: (loaded: number, total: number) => void;
}

export interface UploadFileHandle {
  promise: Promise<FileEntry>;
  abort: () => void;
}

function uploadError(payload: unknown, status: number): ApiError {
  const error = isRecord(payload) && isRecord(payload.error) ? payload.error : {};
  const code =
    typeof error.code === "string" && error.code !== "" ? error.code : ERROR_CODES.internal;
  const message =
    typeof error.message === "string" && error.message !== ""
      ? error.message
      : `Request failed (${status}).`;
  return new ApiError(message, status, code);
}

/** Stream one file to `POST /api/uploads?path=…` via XHR for upload progress and cancellation. */
export function uploadFile(
  file: File,
  targetPath: string,
  options: UploadFileOptions = {},
): UploadFileHandle {
  const xhr = new XMLHttpRequest();
  const promise = new Promise<FileEntry>((resolve, reject) => {
    const form = new FormData();
    form.append("file", file, file.name);

    xhr.open("POST", withBase(`/api/uploads?path=${encodeURIComponent(targetPath)}`));
    xhr.setRequestHeader("Accept", "application/json");

    xhr.upload.onprogress = (event) => {
      const total = event.lengthComputable && event.total > 0 ? event.total : file.size;
      const loaded = total > 0 && event.loaded > total ? total : event.loaded;
      options.onProgress?.(loaded, total);
    };

    xhr.onload = () => {
      let payload: unknown;
      try {
        payload = JSON.parse(xhr.responseText) as unknown;
      } catch {
        payload = undefined;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        const entry = isRecord(payload) && isRecord(payload.entry) ? payload.entry : null;
        if (entry !== null && typeof entry.name === "string" && typeof entry.path === "string") {
          resolve(entry as unknown as FileEntry);
        } else {
          reject(
            new ApiError("Unexpected response from the server.", xhr.status, ERROR_CODES.internal),
          );
        }
        return;
      }
      if (xhr.status === 401) notifyUnauthorized();
      reject(uploadError(payload, xhr.status));
    };
    xhr.onerror = () => reject(new ApiError(NETWORK_MESSAGE, 0, "network"));
    xhr.onabort = () => reject(new ApiError("Upload cancelled.", 0, "cancelled"));

    xhr.send(form);
  });

  return { promise, abort: () => xhr.abort() };
}

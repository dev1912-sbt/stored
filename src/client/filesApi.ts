import type { FileEntry } from "../shared/files";
import type { Job } from "../shared/jobs";
import { apiFetch } from "./api";

export function createFolder(path: string, name: string): Promise<{ entry: FileEntry }> {
  return apiFetch("/api/folders", { method: "POST", body: { path, name } });
}

export function renameEntry(path: string, newName: string): Promise<{ entry: FileEntry }> {
  return apiFetch("/api/files/rename", { method: "POST", body: { path, newName } });
}

export function startJob(
  type: "copy" | "move",
  path: string,
  destination: string,
): Promise<{ job: Job }> {
  return apiFetch(`/api/files/${type}`, { method: "POST", body: { path, destination } });
}

export function startDelete(path: string): Promise<{ job: Job }> {
  return apiFetch("/api/files/delete", { method: "POST", body: { path } });
}

export function fetchJobs(): Promise<{ jobs: Job[] }> {
  return apiFetch("/api/jobs");
}

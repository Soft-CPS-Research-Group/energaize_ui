import { formatDateTime, formatDurationSeconds } from "./time";

export function unionTimingLabel(
  status: string,
  details: Record<string, unknown> | null,
  nowMs: number,
  dispatchedAt?: number | null
): string | null {
  if (!details?.union_run_id || ["queued", "dispatched"].includes(status)) return null;
  const phase = String(details.union_phase).split(".").pop();
  const start = details.union_gpu_running_at;
  if (typeof start === "number" && Number.isFinite(start) && start > 0) {
    return `GPU started ${formatDateTime(start)}`;
  }
  const workerStart = details.started_at;
  if (status === "running" && typeof workerStart === "number" && Number.isFinite(workerStart) && workerStart > 0) {
    return `Execution started ${formatDateTime(workerStart)}`;
  }
  if (phase !== "WAITING_FOR_RESOURCES" || !["setup", "running"].includes(status)) return null;
  const wait = details.union_gpu_wait_started_at;
  if (typeof wait !== "number" || !Number.isFinite(wait) || wait <= 0) {
    if (typeof dispatchedAt === "number" && Number.isFinite(dispatchedAt) && dispatchedAt > 0) {
      return `Waiting for GPU · dispatched ${formatDurationSeconds(nowMs / 1000 - dispatchedAt)} ago`;
    }
    return "Waiting for GPU";
  }
  return `Waiting for GPU · ${formatDurationSeconds(nowMs / 1000 - wait)} (since ${formatDateTime(wait)})`;
}
